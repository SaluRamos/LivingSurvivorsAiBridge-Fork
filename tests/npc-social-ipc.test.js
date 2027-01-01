const test = require("node:test");
const assert = require("node:assert/strict");

const { buildNpcSocialCandidates, checkNpcSocialConversations, checkForcedNpcSocialConversation } = require("../sources/ipc-bridge");

const makeCharacters = () => [
  { id: "npc-a", uuid: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", fullname: "Ana", age: 28, relationships: [], npcSocial: {} },
  { id: "npc-b", uuid: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", fullname: "Beto", age: 29, relationships: [], npcSocial: {} }
];

test("IPC social candidate builder requires two distinct nearby NPC identities", () => {
  const characters = makeCharacters();
  const pairs = buildNpcSocialCandidates({
    observerNpcId: "npc-a",
    center: { x: 10, y: 10, z: 0 },
    nearbyNpcs: [{ id: "npc-b", x: 14, y: 10, z: 0, distance: 4, distanceFrom: "observer_npc" }]
  }, characters);

  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].first.id, "npc-a");
  assert.equal(pairs[0].second.id, "npc-b");
});

test("IPC social scheduler writes bounded conversation response for nearby UUID-backed pair", async () => {
  const characters = makeCharacters();
  const files = [];
  let attempted = null;
  const conversation = {
    id: "social-test-1",
    initiatorUuid: characters[0].uuid,
    initiatorId: characters[0].id,
    targetId: characters[1].id,
    participantUuids: [characters[0].uuid, characters[1].uuid],
    turns: [{ speakerUuid: characters[0].uuid, speakerId: characters[0].id, speakerName: "Ana", text: "Vamos revisar o abrigo." }]
  };
  const result = await checkNpcSocialConversations({
    now: () => 100_000,
    isGameActive: () => true,
    activeIpcDir: "C:\\tmp",
    heartbeat: {
      worldTelemetry: {
        observerNpcId: "npc-a",
        center: { x: 10, y: 10, z: 0 },
        nearbyNpcs: [{ id: "npc-b", x: 13, y: 10, z: 0, distance: 3 }],
        zombies: { pursuing: 0 }
      }
    },
    loadGeneratedCharacters: () => characters,
    saveGeneratedCharacters: () => {},
    syncNpcRosterToIpc: () => {},
    getConfig: () => ({ npcSocial: { enabled: true } }),
    attemptNpcConversation: async (opts) => {
      attempted = opts;
      return { ok: true, started: true, conversation };
    },
    safeWriteFileSync: (filePath, text) => files.push({ filePath, text }),
    addLog: () => {}
  });

  assert.equal(attempted.initiator.uuid, characters[0].uuid);
  assert.equal(attempted.target.uuid, characters[1].uuid);
  assert.equal(result.id, conversation.id);
  assert.equal(files.length, 1);
  assert.match(files[0].filePath, /living_npc_social_response\.json$/);
  assert.match(files[0].text, /Vamos revisar o abrigo/);
});

test("IPC forced conversation validates a nearby pair and writes the selected conversation response", async () => {
  const characters = makeCharacters();
  const files = [];
  let attempted = null;
  const request = {
    id: "forced-request-1",
    initiatorId: "npc-a",
    targetId: "npc-b"
  };
  const conversation = {
    id: "forced-conversation-1",
    initiatorUuid: characters[0].uuid,
    initiatorId: characters[0].id,
    targetId: characters[1].id,
    participantUuids: [characters[0].uuid, characters[1].uuid],
    turns: [{ speakerUuid: characters[0].uuid, speakerId: characters[0].id, speakerName: "Ana", text: "Você também ouviu aquele barulho?" }]
  };
  const response = await checkForcedNpcSocialConversation({
    now: () => 200_000,
    isGameActive: () => true,
    findPendingIpcFile: () => ({ filePath: "C:\\tmp\\living_npc_social_request.json", dir: "C:\\tmp" }),
    safeReadFileSync: () => JSON.stringify(request),
    safeWriteFileSync: (filePath, text) => files.push({ filePath, text }),
    safeStatSync: () => null,
    activeIpcDir: "C:\\tmp",
    heartbeat: {
      worldTelemetry: {
        observerNpcId: "npc-a",
        center: { x: 10, y: 10, z: 0 },
        nearbyNpcs: [{ id: "npc-b", x: 12, y: 10, z: 0, distance: 2 }],
        zombies: { pursuing: 0 }
      }
    },
    loadGeneratedCharacters: () => characters,
    saveGeneratedCharacters: () => {},
    syncNpcRosterToIpc: () => {},
    getConfig: () => ({ npcSocial: { enabled: false } }),
    attemptNpcConversation: async (options) => {
      attempted = options;
      return { ok: true, started: true, conversation };
    },
    addLog: () => {}
  });

  assert.equal(attempted.force, true);
  assert.equal(attempted.initiator.id, "npc-a");
  assert.equal(attempted.target.id, "npc-b");
  assert.equal(response.id, conversation.id);
  assert.equal(response.requestId, request.id);
  assert.equal(files.length, 2);
  assert.match(files[1].filePath, /living_npc_social_response\.json$/);
  const writtenResponse = JSON.parse(files[1].text);
  assert.equal(writtenResponse.conversation.turns[0].text, "Você também ouviu aquele barulho?");
});
