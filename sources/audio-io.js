/**
 * Living Survivors AI - audio-io.js
 * Captura nativa Windows winmm.dll waveIn (16kHz 16-bit Mono) com:
 *   - Escuta contínua por atividade de voz (VAD) + corte automático após 3s de silêncio;
 *   - Pausa automática durante reprodução TTS para não captar a voz do próprio NPC;
 *   - Gravação manual start/stop, reprodução WAV (SoundPlayer) e síntese SAPI local.
 */

const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { isolateVoiceFromWav } = require("./voice-isolation");

const PS_AUDIO_WORKER_SCRIPT = `
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech

$csharp = @"
using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class WinAudioRecorder {
    [StructLayout(LayoutKind.Sequential)]
    public struct WAVEFORMATEX {
        public ushort wFormatTag;
        public ushort nChannels;
        public uint nSamplesPerSec;
        public uint nAvgBytesPerSec;
        public ushort nBlockAlign;
        public ushort wBitsPerSample;
        public ushort cbSize;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct WAVEHDR {
        public IntPtr lpData;
        public uint dwBufferLength;
        public uint dwBytesRecorded;
        public IntPtr dwUser;
        public uint dwFlags;
        public uint dwLoops;
        public IntPtr lpNext;
        public IntPtr reserved;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct WAVEINCAPSW {
        public ushort wMid;
        public ushort wPid;
        public uint vDriverVersion;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
        public string szPname;
        public uint dwFormats;
        public ushort wChannels;
        public ushort wReserved1;
    }

    public delegate void WaveInProc(IntPtr hwi, uint uMsg, IntPtr dwInstance, IntPtr dwParam1, IntPtr dwParam2);

    [DllImport("winmm.dll")] public static extern int waveInGetNumDevs();
    [DllImport("winmm.dll", CharSet = CharSet.Unicode)] public static extern int waveInGetDevCapsW(UIntPtr uDeviceID, out WAVEINCAPSW pwic, uint cbwic);
    [DllImport("winmm.dll")] public static extern int waveOutSetVolume(IntPtr hwo, uint dwVolume);
    [DllImport("winmm.dll")] public static extern int waveInOpen(out IntPtr phwi, uint uDeviceID, ref WAVEFORMATEX pwfx, WaveInProc dwCallback, IntPtr dwInstance, uint fdwOpen);
    [DllImport("winmm.dll")] public static extern int waveInPrepareHeader(IntPtr hwi, IntPtr pwh, int cbwh);
    [DllImport("winmm.dll")] public static extern int waveInUnprepareHeader(IntPtr hwi, IntPtr pwh, int cbwh);
    [DllImport("winmm.dll")] public static extern int waveInAddBuffer(IntPtr hwi, IntPtr pwh, int cbwh);
    [DllImport("winmm.dll")] public static extern int waveInStart(IntPtr hwi);
    [DllImport("winmm.dll")] public static extern int waveInReset(IntPtr hwi);
    [DllImport("winmm.dll")] public static extern int waveInClose(IntPtr hwi);

    [DllImport("winmm.dll")] private static extern int waveOutOpen(out IntPtr output, UIntPtr device, ref WAVEFORMATEX format, IntPtr callback, IntPtr instance, uint flags);
    [DllImport("winmm.dll")] private static extern int waveOutPrepareHeader(IntPtr output, IntPtr header, uint size);
    [DllImport("winmm.dll")] private static extern int waveOutUnprepareHeader(IntPtr output, IntPtr header, uint size);
    [DllImport("winmm.dll")] private static extern int waveOutWrite(IntPtr output, IntPtr header, uint size);
    [DllImport("winmm.dll")] private static extern int waveOutReset(IntPtr output);
    [DllImport("winmm.dll")] private static extern int waveOutClose(IntPtr output);
    private static IntPtr pcmOutput = IntPtr.Zero;
    private static readonly List<IntPtr> pcmHeaders = new List<IntPtr>();
    private static readonly uint pcmHeaderSize = (uint)Marshal.SizeOf(typeof(WAVEHDR));

    private static void CheckWaveOut(int result) {
        if (result != 0) throw new InvalidOperationException("waveOut error " + result);
    }

    public static void OpenPcm() {
        ClosePcm();
        var format = new WAVEFORMATEX {
            wFormatTag = 1, nChannels = 1, nSamplesPerSec = 24000,
            nAvgBytesPerSec = 48000, nBlockAlign = 2, wBitsPerSample = 16
        };
        CheckWaveOut(waveOutOpen(out pcmOutput, new UIntPtr(UInt32.MaxValue), ref format, IntPtr.Zero, IntPtr.Zero, 0));
    }

    public static int PendingPcm() {
        for (int i = pcmHeaders.Count - 1; i >= 0; i--) {
            IntPtr pointer = pcmHeaders[i];
            var header = (WAVEHDR)Marshal.PtrToStructure(pointer, typeof(WAVEHDR));
            if ((header.dwFlags & 1) == 0) continue;
            CheckWaveOut(waveOutUnprepareHeader(pcmOutput, pointer, pcmHeaderSize));
            Marshal.FreeHGlobal(header.lpData);
            Marshal.FreeHGlobal(pointer);
            pcmHeaders.RemoveAt(i);
        }
        return pcmHeaders.Count;
    }

    public static void QueuePcm(string base64) {
        if (pcmOutput == IntPtr.Zero) throw new InvalidOperationException("PCM output is closed.");
        PendingPcm();
        byte[] bytes = Convert.FromBase64String(base64);
        IntPtr data = Marshal.AllocHGlobal(bytes.Length);
        IntPtr pointer = Marshal.AllocHGlobal((int)pcmHeaderSize);
        bool prepared = false;
        try {
            Marshal.Copy(bytes, 0, data, bytes.Length);
            Marshal.StructureToPtr(new WAVEHDR { lpData = data, dwBufferLength = (uint)bytes.Length }, pointer, false);
            CheckWaveOut(waveOutPrepareHeader(pcmOutput, pointer, pcmHeaderSize));
            prepared = true;
            CheckWaveOut(waveOutWrite(pcmOutput, pointer, pcmHeaderSize));
            pcmHeaders.Add(pointer);
        } catch {
            if (prepared) waveOutUnprepareHeader(pcmOutput, pointer, pcmHeaderSize);
            Marshal.FreeHGlobal(data);
            Marshal.FreeHGlobal(pointer);
            throw;
        }
    }

    public static void ClosePcm() {
        if (pcmOutput == IntPtr.Zero) return;
        CheckWaveOut(waveOutReset(pcmOutput));
        PendingPcm();
        CheckWaveOut(waveOutClose(pcmOutput));
        pcmOutput = IntPtr.Zero;
    }

    private static IntPtr hWaveIn = IntPtr.Zero;
    private static IntPtr[] hdrPtrs = null;
    private static IntPtr[] dataPtrs = null;
    private static MemoryStream pcmStream = null;
    private static volatile bool isRecording = false;
    private static volatile bool vadMode = false;
    private static volatile bool vadPaused = false;
    private static volatile int maxPeak = 0;
    private static string targetWavPath = "";
    private static string vadOutputDir = "";
    private static int vadSilenceTargetMs = 3000;
    private static int vadSeq = 0;
    private static bool vadInSpeech = false;
    private static int vadSpeechChunks = 0;
    private static int vadConsecutiveAbove = 0;
    private static int vadSilenceAccumMs = 0;
    private static int vadTotalAccumMs = 0;
    private static int vadUtterancePeak = 0;
    private static double vadNoiseRms = 90.0;
    private static Queue<byte[]> vadPreRoll = new Queue<byte[]>();
    private static MemoryStream vadStream = null;

    private static string activeDeviceName = "Padrao do Windows";
    private static WaveInProc callbackKeepAlive = null;
    private static readonly object syncLock = new object();
    private static readonly object stdoutLock = new object();

    private const uint WAVE_MAPPER = 0xFFFFFFFF;
    private const uint CALLBACK_FUNCTION = 0x00030000;
    private const uint WIM_DATA = 0x3C0;
    private const int BUF_COUNT = 8;
    private const int BUF_BYTES = 6400; // 200ms @ 16kHz 16-bit mono

    public static void WriteStdout(string jsonLine) {
        lock (stdoutLock) {
            Console.Out.WriteLine(jsonLine);
            Console.Out.Flush();
        }
    }

    private static string EscapeJson(string s) {
        if (string.IsNullOrEmpty(s)) return "";
        return s.Replace("\\\\", "\\\\\\\\").Replace("\\"", "\\\\\\"").Replace("\\r", "").Replace("\\n", " ");
    }

    public static string GetDeviceName(uint devId) {
        if (devId == WAVE_MAPPER) return "Windows Default Mapper";
        try {
            WAVEINCAPSW caps;
            int rc = waveInGetDevCapsW((UIntPtr)devId, out caps, (uint)Marshal.SizeOf(typeof(WAVEINCAPSW)));
            if (rc == 0 && !string.IsNullOrWhiteSpace(caps.szPname)) {
                return caps.szPname.Replace(":", " ").Trim();
            }
        } catch {}
        return "Mic #" + devId;
    }

    public static string ListDevicesSummary() {
        int n = waveInGetNumDevs();
        if (n <= 0) return "Nenhum";
        List<string> names = new List<string>();
        for (uint i = 0; i < (uint)n; i++) {
            names.Add("[" + i + "] " + GetDeviceName(i));
        }
        return string.Join(" | ", names.ToArray());
    }

    private static void WriteWavFile(string outPath, byte[] pcmBytes) {
        using (FileStream fs = new FileStream(outPath, FileMode.Create, FileAccess.Write))
        using (BinaryWriter bw = new BinaryWriter(fs)) {
            int dataLen = pcmBytes.Length;
            bw.Write(Encoding.ASCII.GetBytes("RIFF"));
            bw.Write(36 + dataLen);
            bw.Write(Encoding.ASCII.GetBytes("WAVEfmt "));
            bw.Write(16);
            bw.Write((ushort)1);
            bw.Write((ushort)1);
            bw.Write((uint)16000);
            bw.Write((uint)32000);
            bw.Write((ushort)2);
            bw.Write((ushort)16);
            bw.Write(Encoding.ASCII.GetBytes("data"));
            bw.Write(dataLen);
            bw.Write(pcmBytes);
        }
    }

    private static void ResetVadUtteranceState() {
        vadInSpeech = false;
        vadSpeechChunks = 0;
        vadConsecutiveAbove = 0;
        vadSilenceAccumMs = 0;
        vadTotalAccumMs = 0;
        vadUtterancePeak = 0;
        vadPreRoll.Clear();
        if (vadStream != null) {
            vadStream.Dispose();
            vadStream = null;
        }
    }

    private static void ProcessVadChunk(byte[] chunk) {
        if (vadPaused || chunk == null || chunk.Length < 4) {
            if (vadInSpeech || vadPreRoll.Count > 0) {
                ResetVadUtteranceState();
            }
            return;
        }

        int chunkPeak = 0;
        long sumSq = 0;
        int sampleCount = chunk.Length / 2;
        for (int i = 0; i + 1 < chunk.Length; i += 2) {
            short s = (short)(chunk[i] | (chunk[i + 1] << 8));
            int abs = s == short.MinValue ? 32767 : Math.Abs((int)s);
            if (abs > chunkPeak) chunkPeak = abs;
            sumSq += (long)abs * (long)abs;
        }
        double chunkRms = sampleCount > 0 ? Math.Sqrt((double)sumSq / sampleCount) : 0.0;
        int chunkMs = Math.Max(20, (chunk.Length * 1000) / 32000);

        double rmsThreshold = Math.Max(190.0, vadNoiseRms * 2.6);
        double peakThreshold = Math.Max(600.0, vadNoiseRms * 4.5);
        bool isSpeechChunk = (chunkRms >= rmsThreshold && chunkPeak >= peakThreshold);

        if (!vadInSpeech) {
            if (!isSpeechChunk) {
                vadConsecutiveAbove = 0;
                vadNoiseRms = Math.Max(45.0, Math.Min(420.0, vadNoiseRms * 0.94 + chunkRms * 0.06));
                vadPreRoll.Enqueue(chunk);
                while (vadPreRoll.Count > 3) vadPreRoll.Dequeue();
                return;
            }

            vadConsecutiveAbove++;
            bool strongOnset = (chunkRms >= rmsThreshold * 1.35 && chunkPeak >= peakThreshold * 1.25);
            if (vadConsecutiveAbove < 2 && !strongOnset) {
                vadPreRoll.Enqueue(chunk);
                while (vadPreRoll.Count > 3) vadPreRoll.Dequeue();
                return;
            }

            vadInSpeech = true;
            vadSpeechChunks = vadConsecutiveAbove;
            vadSilenceAccumMs = 0;
            vadTotalAccumMs = 0;
            vadUtterancePeak = chunkPeak;
            vadStream = new MemoryStream();
            while (vadPreRoll.Count > 0) {
                byte[] pre = vadPreRoll.Dequeue();
                vadStream.Write(pre, 0, pre.Length);
                vadTotalAccumMs += (pre.Length * 1000) / 32000;
            }
            vadStream.Write(chunk, 0, chunk.Length);
            vadTotalAccumMs += chunkMs;
            WriteStdout("{\\"event\\":\\"vad_speech_start\\",\\"peak\\":" + chunkPeak + "}");
            return;
        }

        // Ja estamos gravando uma fala em andamento
        vadStream.Write(chunk, 0, chunk.Length);
        vadTotalAccumMs += chunkMs;
        if (chunkPeak > vadUtterancePeak) vadUtterancePeak = chunkPeak;

        if (isSpeechChunk) {
            vadSpeechChunks++;
            vadSilenceAccumMs = 0;
        } else {
            vadSilenceAccumMs += chunkMs;
        }

        // Finaliza ao completar 3s (vadSilenceTargetMs) de silencio apos falar, ou teto de 25s
        if (vadSilenceAccumMs >= vadSilenceTargetMs || vadTotalAccumMs >= 25000) {
            int recordedSpeechChunks = vadSpeechChunks;
            int peak = vadUtterancePeak;
            int silenceTailToTrimBytes = 0;
            if (vadSilenceAccumMs > 500) {
                int trimMs = vadSilenceAccumMs - 500;
                silenceTailToTrimBytes = (trimMs * 32000) / 1000;
                silenceTailToTrimBytes -= (silenceTailToTrimBytes % 2);
            }
            byte[] rawBytes = vadStream.ToArray();
            ResetVadUtteranceState();

            // Exige ao menos ~400ms de voz ativa real para evitar cliques isolados de teclado/mouse
            if (recordedSpeechChunks < 2 || rawBytes.Length < 9600) {
                return;
            }

            int finalLen = rawBytes.Length;
            if (silenceTailToTrimBytes > 0 && finalLen - silenceTailToTrimBytes >= 9600) {
                finalLen -= silenceTailToTrimBytes;
            }
            byte[] finalPcm = rawBytes;
            if (finalLen < rawBytes.Length) {
                finalPcm = new byte[finalLen];
                Buffer.BlockCopy(rawBytes, 0, finalPcm, 0, finalLen);
            }

            string outFile = Path.Combine(vadOutputDir, "vad_utterance_" + (++vadSeq) + ".wav");
            try {
                WriteWavFile(outFile, finalPcm);
                WriteStdout(
                    "{\\"event\\":\\"vad_utterance\\",\\"file\\":\\"" + EscapeJson(outFile) +
                    "\\",\\"bytes\\":" + finalPcm.Length +
                    ",\\"peak\\":" + peak + "}"
                );
            } catch (Exception ex) {
                WriteStdout("{\\"event\\":\\"vad_error\\",\\"error\\":\\"" + EscapeJson(ex.Message) + "\\"}");
            }
        }
    }

    private static void OnWaveIn(IntPtr hwi, uint uMsg, IntPtr dwInstance, IntPtr dwParam1, IntPtr dwParam2) {
        if (uMsg != WIM_DATA || dwParam1 == IntPtr.Zero) return;
        lock (syncLock) {
            if (!isRecording || hWaveIn == IntPtr.Zero) return;
            WAVEHDR hdr = (WAVEHDR)Marshal.PtrToStructure(dwParam1, typeof(WAVEHDR));
            if (hdr.dwBytesRecorded > 0 && hdr.lpData != IntPtr.Zero) {
                byte[] chunk = new byte[hdr.dwBytesRecorded];
                Marshal.Copy(hdr.lpData, chunk, 0, (int)hdr.dwBytesRecorded);

                if (vadMode) {
                    ProcessVadChunk(chunk);
                } else if (pcmStream != null) {
                    pcmStream.Write(chunk, 0, chunk.Length);
                    for (int i = 0; i + 1 < chunk.Length; i += 2) {
                        short s = (short)(chunk[i] | (chunk[i + 1] << 8));
                        int abs = s == short.MinValue ? 32767 : Math.Abs((int)s);
                        if (abs > maxPeak) maxPeak = abs;
                    }
                }
            }
            if (isRecording && hWaveIn != IntPtr.Zero) {
                waveInAddBuffer(hWaveIn, dwParam1, Marshal.SizeOf(typeof(WAVEHDR)));
            }
        }
    }

    private static string OpenWaveInDevice() {
        int devs = waveInGetNumDevs();
        if (devs <= 0) {
            return "ERR:Nenhum microfone detectado no Windows.";
        }
        callbackKeepAlive = new WaveInProc(OnWaveIn);

        WAVEFORMATEX fmt = new WAVEFORMATEX();
        fmt.wFormatTag = 1; // PCM
        fmt.nChannels = 1;
        fmt.nSamplesPerSec = 16000;
        fmt.wBitsPerSample = 16;
        fmt.nBlockAlign = 2;
        fmt.nAvgBytesPerSec = 32000;
        fmt.cbSize = 0;

        activeDeviceName = "Padrao do Windows (WAVE_MAPPER)";
        int rc = waveInOpen(out hWaveIn, WAVE_MAPPER, ref fmt, callbackKeepAlive, IntPtr.Zero, CALLBACK_FUNCTION);
        if (rc != 0 || hWaveIn == IntPtr.Zero) {
            activeDeviceName = GetDeviceName(0);
            rc = waveInOpen(out hWaveIn, 0, ref fmt, callbackKeepAlive, IntPtr.Zero, CALLBACK_FUNCTION);
        }
        if (rc != 0 || hWaveIn == IntPtr.Zero) {
            hWaveIn = IntPtr.Zero;
            return "ERR:Falha ao abrir microfone (winmm code " + rc + "). Verifique permissoes de microfone no Windows.";
        }

        hdrPtrs = new IntPtr[BUF_COUNT];
        dataPtrs = new IntPtr[BUF_COUNT];
        int hdrSize = Marshal.SizeOf(typeof(WAVEHDR));

        for (int i = 0; i < BUF_COUNT; i++) {
            dataPtrs[i] = Marshal.AllocHGlobal(BUF_BYTES);
            WAVEHDR hdr = new WAVEHDR();
            hdr.lpData = dataPtrs[i];
            hdr.dwBufferLength = (uint)BUF_BYTES;
            hdrPtrs[i] = Marshal.AllocHGlobal(hdrSize);
            Marshal.StructureToPtr(hdr, hdrPtrs[i], false);
            waveInPrepareHeader(hWaveIn, hdrPtrs[i], hdrSize);
            waveInAddBuffer(hWaveIn, hdrPtrs[i], hdrSize);
        }

        isRecording = true;
        int st = waveInStart(hWaveIn);
        if (st != 0) {
            isRecording = false;
            return "ERR:Falha ao iniciar captura de audio (code " + st + ").";
        }
        return "OK:" + devs;
    }

    public static string StartVad(string outDir, int silenceMs) {
        lock (syncLock) {
            if (isRecording && vadMode && hWaveIn != IntPtr.Zero) {
                vadSilenceTargetMs = silenceMs > 500 ? silenceMs : 3000;
                return "OK:ALREADY_ACTIVE";
            }
        }
        StopRecording();
        lock (syncLock) {
            vadMode = true;
            vadPaused = false;
            vadOutputDir = outDir;
            vadSilenceTargetMs = silenceMs > 500 ? silenceMs : 3000;
            ResetVadUtteranceState();
            return OpenWaveInDevice();
        }
    }

    public static void SetVadPaused(bool paused) {
        lock (syncLock) {
            vadPaused = paused;
            if (paused) {
                ResetVadUtteranceState();
            }
        }
    }

    public static string StartRecording(string outPath) {
        StopRecording();
        lock (syncLock) {
            vadMode = false;
            vadPaused = false;
            targetWavPath = outPath;
            pcmStream = new MemoryStream();
            maxPeak = 0;
            return OpenWaveInDevice();
        }
    }

    public static string StopRecording() {
        byte[] pcmBytes = null;
        int peak = 0;
        string outPath = "";
        string devName = activeDeviceName;
        bool wasVad = false;

        lock (syncLock) {
            if (hWaveIn == IntPtr.Zero) {
                return "IDLE";
            }
            wasVad = vadMode;
            isRecording = false;
            vadMode = false;
            outPath = targetWavPath;
        }

        waveInReset(hWaveIn);

        lock (syncLock) {
            int hdrSize = Marshal.SizeOf(typeof(WAVEHDR));
            if (hdrPtrs != null) {
                for (int i = 0; i < hdrPtrs.Length; i++) {
                    if (hdrPtrs[i] != IntPtr.Zero) {
                        waveInUnprepareHeader(hWaveIn, hdrPtrs[i], hdrSize);
                        Marshal.FreeHGlobal(hdrPtrs[i]);
                    }
                    if (dataPtrs != null && dataPtrs[i] != IntPtr.Zero) {
                        Marshal.FreeHGlobal(dataPtrs[i]);
                    }
                }
            }
            hdrPtrs = null;
            dataPtrs = null;

            waveInClose(hWaveIn);
            hWaveIn = IntPtr.Zero;

            ResetVadUtteranceState();

            if (pcmStream != null) {
                pcmBytes = pcmStream.ToArray();
                pcmStream.Dispose();
                pcmStream = null;
            }
            peak = maxPeak;
        }

        if (wasVad) {
            return "OK:0:0:0:" + devName;
        }

        if (pcmBytes == null) pcmBytes = new byte[0];
        if (!string.IsNullOrEmpty(outPath)) {
            WriteWavFile(outPath, pcmBytes);
        }

        return "OK:" + pcmBytes.Length + ":" + peak + ":0:" + devName;
    }
}
"@

Add-Type -TypeDefinition $csharp -Language CSharp -ErrorAction Stop
try { [WinAudioRecorder]::waveOutSetVolume([IntPtr]::Zero, [uint32]::MaxValue) | Out-Null } catch {}

$player = New-Object System.Media.SoundPlayer
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.Volume = 100
try {
    $ptVoice = $synth.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like "pt-*" } | Select-Object -First 1
    if ($ptVoice) {
        $synth.SelectVoice($ptVoice.VoiceInfo.Name)
    }
} catch {}

[WinAudioRecorder]::WriteStdout('{"id":"init","ok":true,"ready":true}')

while (($line = [Console]::In.ReadLine()) -ne $null) {
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    $id = "0"
    try {
        $req = $line | ConvertFrom-Json
        $id = [string]$req.id
        $cmd = [string]$req.cmd

        if ($cmd -eq "start_vad") {
            $silMs = if ($null -ne $req.silenceMs) { [int]$req.silenceMs } else { 3000 }
            $res = [WinAudioRecorder]::StartVad([string]$req.dir, $silMs)
            if ($res.StartsWith("OK:")) {
                $resp = @{ id = $id; ok = $true; status = $res } | ConvertTo-Json -Compress
                [WinAudioRecorder]::WriteStdout($resp)
            } else {
                $resp = @{ id = $id; ok = $false; error = $res } | ConvertTo-Json -Compress
                [WinAudioRecorder]::WriteStdout($resp)
            }
        }
        elseif ($cmd -eq "stop_vad") {
            $res = [WinAudioRecorder]::StopRecording()
            $resp = @{ id = $id; ok = $true; status = $res } | ConvertTo-Json -Compress
            [WinAudioRecorder]::WriteStdout($resp)
        }
        elseif ($cmd -eq "pause_vad") {
            [WinAudioRecorder]::SetVadPaused([bool]$req.paused)
            $resp = @{ id = $id; ok = $true } | ConvertTo-Json -Compress
            [WinAudioRecorder]::WriteStdout($resp)
        }
        elseif ($cmd -eq "start_rec") {
            $res = [WinAudioRecorder]::StartRecording([string]$req.file)
            if ($res.StartsWith("OK:")) {
                $parts = $res.Split(":")
                $opened = [int]$parts[1]
                $resp = @{ id = $id; ok = $true; opened = $opened; status = $res } | ConvertTo-Json -Compress
                [WinAudioRecorder]::WriteStdout($resp)
            } else {
                $resp = @{ id = $id; ok = $false; error = $res } | ConvertTo-Json -Compress
                [WinAudioRecorder]::WriteStdout($resp)
            }
        }
        elseif ($cmd -eq "stop_rec") {
            $res = [WinAudioRecorder]::StopRecording()
            if ($res.StartsWith("OK:")) {
                $parts = $res.Split(":")
                $bytes = [int]$parts[1]
                $peak = [int]$parts[2]
                $rms = [int]$parts[3]
                $devName = if ($parts.Length -ge 5) { $parts[4] } else { "Padrao" }
                $resp = @{ id = $id; ok = $true; bytes = $bytes; peak = $peak; rms = $rms; deviceName = $devName } | ConvertTo-Json -Compress
                [WinAudioRecorder]::WriteStdout($resp)
            } else {
                $resp = @{ id = $id; ok = $false; error = $res } | ConvertTo-Json -Compress
                [WinAudioRecorder]::WriteStdout($resp)
            }
        }
        elseif ($cmd -eq "play_wav") {
            try { $player.Stop() } catch {}
            $player.SoundLocation = [string]$req.file
            $player.Load()
            $player.Play()
            $resp = @{ id = $id; ok = $true } | ConvertTo-Json -Compress
            [WinAudioRecorder]::WriteStdout($resp)
        }
        elseif ($cmd -eq "stop_play") {
            try { $player.Stop() } catch {}
            [WinAudioRecorder]::ClosePcm()
            $resp = @{ id = $id; ok = $true } | ConvertTo-Json -Compress
            [WinAudioRecorder]::WriteStdout($resp)
        }
        elseif ($cmd -eq "open_pcm" -or $cmd -eq "queue_pcm" -or $cmd -eq "pending_pcm" -or $cmd -eq "close_pcm") {
            $pending = 0
            if ($cmd -eq "open_pcm") { [WinAudioRecorder]::OpenPcm() }
            elseif ($cmd -eq "queue_pcm") { [WinAudioRecorder]::QueuePcm([string]$req.pcm) }
            elseif ($cmd -eq "pending_pcm") { $pending = [WinAudioRecorder]::PendingPcm() }
            else { [WinAudioRecorder]::ClosePcm() }
            $resp = @{ id = $id; ok = $true; pending = $pending } | ConvertTo-Json -Compress
            [WinAudioRecorder]::WriteStdout($resp)
        }
        elseif ($cmd -eq "sapi_tts") {
            $outFile = [string]$req.file
            $rate = if ($null -ne $req.rate) { [int]$req.rate } else { 1 }
            $synth.Rate = $rate
            $fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(24000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
            $ms = New-Object System.IO.MemoryStream
            $synth.SetOutputToAudioStream($ms, $fmt)
            $synth.Speak([string]$req.text)
            $synth.SetOutputToNull()
            [System.IO.File]::WriteAllBytes($outFile, $ms.ToArray())
            $ms.Dispose()
            $resp = @{ id = $id; ok = $true } | ConvertTo-Json -Compress
            [WinAudioRecorder]::WriteStdout($resp)
        }
        elseif ($cmd -eq "ping") {
            $devs = [WinAudioRecorder]::waveInGetNumDevs()
            $summary = [WinAudioRecorder]::ListDevicesSummary()
            $resp = @{ id = $id; ok = $true; micDevices = $devs; micSummary = $summary } | ConvertTo-Json -Compress
            [WinAudioRecorder]::WriteStdout($resp)
        }
    } catch {
        $errResp = @{ id = $id; ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
        [WinAudioRecorder]::WriteStdout($errResp)
    }
}
`;

function normalizeAudioIfQuiet(rawWavBuf) {
  if (!rawWavBuf || rawWavBuf.length <= 44) {
    return { wavBuffer: rawWavBuf, rawPeak: 0, boostedPeak: 0, appliedGain: 1.0 };
  }
  const headerSize = 44;
  const sampleCount = Math.floor((rawWavBuf.length - headerSize) / 2);
  if (sampleCount < 16) {
    return { wavBuffer: rawWavBuf, rawPeak: 0, boostedPeak: 0, appliedGain: 1.0 };
  }

  let maxPeak = 0;
  for (let i = 0; i < sampleCount; i++) {
    const s = Math.abs(rawWavBuf.readInt16LE(headerSize + i * 2));
    if (s > maxPeak) maxPeak = s;
  }

  if (maxPeak >= 3500 || maxPeak <= 25) {
    return { wavBuffer: rawWavBuf, rawPeak: maxPeak, boostedPeak: maxPeak, appliedGain: 1.0 };
  }

  const targetPeak = 16000;
  const gain = Math.min(4.5, targetPeak / maxPeak);
  const outBuf = Buffer.alloc(rawWavBuf.length);
  rawWavBuf.copy(outBuf);

  let newPeak = 0;
  for (let i = 0; i < sampleCount; i++) {
    const s = rawWavBuf.readInt16LE(headerSize + i * 2);
    const scaled = Math.max(-32767, Math.min(32767, Math.round(s * gain)));
    const absVal = Math.abs(scaled);
    if (absVal > newPeak) newPeak = absVal;
    outBuf.writeInt16LE(scaled, headerSize + i * 2);
  }

  return {
    wavBuffer: outBuf,
    rawPeak: maxPeak,
    boostedPeak: newPeak,
    appliedGain: Math.round(gain * 10) / 10
  };
}

function estimateWavDurationMs(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat || stat.size <= 44) return 0;
    const fd = fs.openSync(filePath, "r");
    const hdr = Buffer.alloc(44);
    fs.readSync(fd, hdr, 0, 44, 0);
    fs.closeSync(fd);
    const byteRate = hdr.readUInt32LE(28);
    if (byteRate > 0) {
      return Math.round(((stat.size - 44) / byteRate) * 1000);
    }
  } catch (e) {}
  return 0;
}

function enhanceCapturedMicWav(rawWavBuf, options = {}) {
  const mode = options.voiceIsolation ?? options.mode ?? "standard";
  const isolated = isolateVoiceFromWav(rawWavBuf, { mode });
  if (isolated.isWav) {
    return isolated;
  }
  return {
    ...normalizeAudioIfQuiet(rawWavBuf),
    applied: false,
    isWav: false,
    mode,
    hasSpeech: true,
    noiseReductionDb: 0
  };
}

class WindowsAudioIO {
  constructor() {
    this.proc = null;
    this.ready = false;
    this.reqSeq = 0;
    this.pending = new Map();
    this.stdoutBuf = "";
    this.tempDir = path.join(os.tmpdir(), "living_survivors_ai_audio");
    if (!fs.existsSync(this.tempDir)) {
      fs.mkdirSync(this.tempDir, { recursive: true });
    }
    this.workerScriptPath = path.join(this.tempDir, "audio_worker.ps1");
    fs.writeFileSync(this.workerScriptPath, "\uFEFF" + PS_AUDIO_WORKER_SCRIPT, "utf8");
    this.isRecording = false;
    this.isVadActive = false;
    this.vadResumeTimer = null;
    this.onVadSpeechStart = null;
    this.onVadUtterance = null;
    this.currentCaptureFile = path.join(this.tempDir, "mic_capture.wav");
  }

  ensureStarted() {
    if (this.proc && !this.proc.killed) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      this.ready = false;
      this.proc = spawn("powershell.exe", [
        "-NoProfile",
        "-ExecutionPolicy", "Bypass",
        "-File", this.workerScriptPath
      ], {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true
      });

      const initTimeout = setTimeout(() => {
        resolve();
      }, 6500);

      this.proc.stdout.setEncoding("utf8");
      this.proc.stderr.on("data", chunk => console.error("[Audio worker]", chunk.toString().trim()));
      this.proc.stdout.on("data", (chunk) => {
        this.stdoutBuf += chunk;
        let idx;
        while ((idx = this.stdoutBuf.indexOf("\n")) >= 0) {
          const line = this.stdoutBuf.slice(0, idx).trim();
          this.stdoutBuf = this.stdoutBuf.slice(idx + 1);
          if (!line || !line.startsWith("{")) continue;
          try {
            const msg = JSON.parse(line);
            if (msg.id === "init") {
              this.ready = true;
              clearTimeout(initTimeout);
              resolve();
            } else if (msg.event === "vad_speech_start") {
              if (typeof this.onVadSpeechStart === "function") {
                this.onVadSpeechStart(msg);
              }
            } else if (msg.event === "vad_utterance") {
              if (typeof this.onVadUtterance === "function") {
                const bytes = Number(msg.bytes || 0);
                this.onVadUtterance({
                  filePath: msg.file,
                  bytes,
                  durationSec: Math.round((bytes / 32000) * 100) / 100,
                  peak: Number(msg.peak || 0)
                });
              }
            } else if (msg.id !== undefined && this.pending.has(String(msg.id))) {
              const p = this.pending.get(String(msg.id));
              this.pending.delete(String(msg.id));
              clearTimeout(p.timer);
              p.resolve(msg);
            }
          } catch (e) {}
        }
      });

      this.proc.on("exit", () => {
        clearTimeout(initTimeout);
        resolve();
        this.proc = null;
        this.ready = false;
        this.isRecording = false;
        this.isVadActive = false;
        for (const [, p] of this.pending) {
          clearTimeout(p.timer);
          p.resolve({ ok: false, error: "Audio worker encerrado." });
        }
        this.pending.clear();
      });
    });
  }

  async sendCommand(cmd, params = {}, timeoutMs = 10000) {
    await this.ensureStarted();
    if (!this.proc || !this.proc.stdin.writable) {
      return { ok: false, error: "Worker de audio indisponivel." };
    }
    const id = String(++this.reqSeq);
    const payload = JSON.stringify({ id, cmd, ...params }) + "\n";

    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({ ok: false, error: `Timeout no comando de audio: ${cmd}` });
      }, timeoutMs);

      this.pending.set(id, { resolve, timer });
      this.proc.stdin.write(payload, "utf8");
    });
  }

  async startContinuousVad(silenceMs = 3000) {
    if (this.isVadActive) return { ok: true, alreadyActive: true };
    const res = await this.sendCommand("start_vad", { dir: this.tempDir, silenceMs }, 6000);
    if (res.ok) {
      this.isVadActive = true;
      this.isRecording = false;
    }
    return res;
  }

  async stopContinuousVad() {
    if (this.vadResumeTimer) {
      clearTimeout(this.vadResumeTimer);
      this.vadResumeTimer = null;
    }
    if (!this.isVadActive) return { ok: true };
    this.isVadActive = false;
    return this.sendCommand("stop_vad", {}, 5000);
  }

  async setVadPaused(paused) {
    if (this.vadResumeTimer) {
      clearTimeout(this.vadResumeTimer);
      this.vadResumeTimer = null;
    }
    if (!this.isVadActive) return { ok: true };
    return this.sendCommand("pause_vad", { paused: Boolean(paused) }, 3000);
  }

  async startRecording() {
    this.isVadActive = false;
    await this.stopPlayback();
    const res = await this.sendCommand("start_rec", { file: this.currentCaptureFile }, 6000);
    if (res.ok) {
      this.isRecording = true;
    }
    return res;
  }

  async stopRecording() {
    this.isRecording = false;
    const res = await this.sendCommand("stop_rec", {}, 6000);
    if (!res.ok) {
      return res;
    }
    const bytes = Number(res.bytes || 0);
    const durationSec = bytes / 32000;
    return {
      ok: true,
      filePath: this.currentCaptureFile,
      bytes,
      durationSec: Math.round(durationSec * 100) / 100,
      peak: Number(res.peak || 0),
      rms: Number(res.rms || 0),
      deviceName: String(res.deviceName || "Padrao")
    };
  }

  async cancelRecording() {
    if (this.isRecording) {
      this.isRecording = false;
      await this.sendCommand("stop_rec", {}, 4000);
    }
  }

  async playWav(filePath) {
    if (!fs.existsSync(filePath)) {
      return { ok: false, error: "Arquivo WAV nao encontrado." };
    }
    if (this.isVadActive) {
      await this.setVadPaused(true);
    }
    const durationMs = estimateWavDurationMs(filePath);
    const res = await this.sendCommand("play_wav", { file: filePath }, 6000);
    if (this.isVadActive) {
      const resumeDelay = Math.max(600, durationMs + 450);
      this.vadResumeTimer = setTimeout(() => {
        this.vadResumeTimer = null;
        if (this.isVadActive) {
          this.sendCommand("pause_vad", { paused: false }, 3000).catch(() => {});
        }
      }, resumeDelay);
    }
    return res;
  }

  async stopPlayback() {
    this.pcmPlaybackAbort?.abort();
    if (this.vadResumeTimer) {
      clearTimeout(this.vadResumeTimer);
      this.vadResumeTimer = null;
      if (this.isVadActive) {
        this.sendCommand("pause_vad", { paused: false }, 3000).catch(() => {});
      }
    }
    return this.sendCommand("stop_play", {}, 3000);
  }

  async playPcmStream(createStream, onFirstAudio) {
    const abort = new AbortController();
    this.pcmPlaybackAbort = abort;
    let opened = false;
    let pausedVad = false;
    let expectedEndAt = 0;
    const command = async (id, args = {}) => {
      const result = await this.sendCommand(id, args, 6000);
      if (!result.ok) throw new Error(result.error || `Falha no áudio PCM (${id}).`);
      return result;
    };
    try {
      for await (const event of createStream(abort.signal)) {
        abort.signal.throwIfAborted();
        if (event.type !== "audio") continue;
        const first = !opened;
        if (first) {
          if (this.isVadActive) {
            await this.setVadPaused(true);
            pausedVad = true;
          }
          abort.signal.throwIfAborted();
          await command("open_pcm");
          opened = true;
        }
        abort.signal.throwIfAborted();
        await command("queue_pcm", { pcm: event.pcm.toString("base64") });
        expectedEndAt = Math.max(expectedEndAt, Date.now()) + event.pcm.length / 48;
        if (first) onFirstAudio(event);
      }
      while (opened && !abort.signal.aborted && (await command("pending_pcm")).pending > 0) {
        if (Date.now() > expectedEndAt + 10000) throw new Error("A saída de áudio PCM parou de avançar.");
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    } catch (error) {
      if (!abort.signal.aborted) throw error;
    } finally {
      if (opened) await command("close_pcm").catch(() => {});
      if (pausedVad && this.isVadActive) await this.setVadPaused(false).catch(() => {});
      if (this.pcmPlaybackAbort === abort) this.pcmPlaybackAbort = null;
    }
  }

  async synthesizeSapiFallbackPcm(text, rate = 2) {
    const outRawPath = path.join(this.tempDir, `sapi_fallback_${Date.now()}.pcm`);
    const res = await this.sendCommand("sapi_tts", { text, file: outRawPath, rate }, 12000);
    if (res.ok && fs.existsSync(outRawPath)) {
      const buf = fs.readFileSync(outRawPath);
      try { fs.unlinkSync(outRawPath); } catch (e) {}
      return buf;
    }
    throw new Error(res.error || "Falha no fallback local SAPI TTS.");
  }

  async getStatus() {
    const res = await this.sendCommand("ping", {}, 4000);
    return {
      ready: this.ready,
      isRecording: this.isRecording,
      isVadActive: this.isVadActive,
      micDevices: res.ok ? Number(res.micDevices || 0) : 0,
      micSummary: res.ok ? String(res.micSummary || "") : ""
    };
  }
}

module.exports = {
  audioIO: new WindowsAudioIO(),
  enhanceCapturedMicWav
};
