local fixPath = assert(arg[1], "LivingErrorMagnifierFix.lua path missing")

local function makeErrorList(values)
    return {
        size = function() return #values end,
        get = function(_, index) return values[index + 1] end
    }
end

local storage = ""
local engineErrors = {}
local engineErrorCount = 0
local errorMagnifier

function getLuaDebuggerErrors()
    return makeErrorList(engineErrors)
end

function getLuaDebuggerErrorCount()
    return engineErrorCount
end

function getFileReader(name)
    if name ~= "errorMagnifier_history.txt" or storage == "" then return nil end
    local lines = {}
    for line in (storage .. "\n"):gmatch("(.-)\n") do
        lines[#lines + 1] = line
    end
    local index = 0
    return {
        readLine = function()
            index = index + 1
            return lines[index]
        end,
        close = function() end
    }
end

function getFileWriter(name, _, append)
    assert(name == "errorMagnifier_history.txt")
    if not append then storage = "" end
    return {
        write = function(_, text) storage = storage .. text end,
        close = function() end
    }
end

local function makeMagnifier()
    return {
        parsedErrors = {},
        parsedErrorsKeyed = {},
        errorTimestamps = {},
        errorCount = 0,
        currentTab = "errors",
        hiddenMode = false,
        MainWindow = { instance = nil },
        getRealTimeStamp = function() return "2027-01-01" end,
        refreshErrorDisplay = function() end
    }
end

local function installFix()
    errorMagnifier = makeMagnifier()
    require = function(name)
        assert(name == "errorMagnifier_Main")
        return errorMagnifier
    end
    return dofile(fixPath)
end

for i = 4, 43 do
    engineErrors[#engineErrors + 1] = "stack frame for error " .. tostring(i)
end
engineErrorCount = 43

assert(installFix() == true)
assert(errorMagnifier.errorCount == 43)
assert(errorMagnifier.parsedErrors["stack frame for error 4"] == 1)
assert(errorMagnifier.parsedErrors["stack frame for error 43"] == 1)
assert(errorMagnifier.parsedErrors["stack frame for error 3"] == nil)
assert(errorMagnifier.missedErrorCount == 3)
assert(storage:find("stack frame for error 43", 1, true), "captured errors should be persisted")

engineErrors[#engineErrors + 1] = "stack frame for error 44"
table.remove(engineErrors, 1)
engineErrorCount = 44
errorMagnifier.parseErrors()
assert(errorMagnifier.parsedErrors["stack frame for error 44"] == 1,
    "new errors should be retained even after the game error buffer rolls over")

engineErrors = {}
engineErrorCount = 0
assert(installFix() == true)
assert(errorMagnifier.parsedErrors["stack frame for error 43"] == 1,
    "persisted history should be restored on the next game session")
assert(errorMagnifier.parsedErrors["stack frame for error 44"] == 1,
    "the most recent error should survive a game restart")

print("ErrorMagnifier capture and persistence tests passed")
