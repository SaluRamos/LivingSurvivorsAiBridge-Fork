local qolPath, compatibilityPath = ...
local file = assert(io.open(qolPath, "r"))
local source = file:read("*a")
file:close()

local function installedCode(first, nextSection)
    local start = assert(source:find(first, 1, true), first)
    local finish = assert(source:find(nextSection, start, true), nextSection)
    return source:sub(start, finish - 1)
end

local onGameStart
Events = { OnGameStart = { Add = function(callback) onGameStart = callback end } }
local compatibility = io.open(compatibilityPath, "r")
if compatibility then
    compatibility:close()
    dofile(compatibilityPath)
end

local now, speed, multiplier, blocked
local function closed() return false end
isInventoryOpen = closed
isRadialMenuOpen = closed
isDeviceOrMenuOpen = closed
isContextMenuOpen = closed
function getTimestampMs() return now end
function getGameSpeed() return speed end
function setGameSpeed(value) speed = value end
function getGameTime()
    return {
        getTrueMultiplier = function() return multiplier end,
        setMultiplier = function(_, value) multiplier = value end,
    }
end

local function zombie(data)
    return {
        getVariableBoolean = function() return false end,
        hasModData = function() return data ~= nil end,
        getModData = function() return data end,
        isDead = function() return false end,
        getX = function() return 2 end,
        getY = function() return 0 end,
        getZ = function() return 0 end,
    }
end

local ally = zombie({ isLivingSurvivor = true })
local hostile = zombie({ isLivingSurvivor = true, livingSurvivorHostile = true })
local ordinary = zombie()
local otherCompanion = zombie({ notAloneBody = true })

local function check(label, entries, shouldBlock)
    ProjectViewpointQOL = {
        desiredFastForwardSpeed = 3,
        desiredFastForwardMultiplier = 20,
        notify = function() end,
    }
    ProjectViewpointQOLOptions = { autoWalkZombieSafety = true, autoWalkZombieRadius = 10 }
    assert(loadstring(
        installedCode("function ProjectViewpointQOL.isCompanionBodyRaw", "local function startAutoWalk")
        .. installedCode("function ProjectViewpointQOL.updateFastForwardKeepAlive", "-- Feature 2i:")
    ))()
    if onGameStart then
        onGameStart()
        onGameStart()
    end

    local list = {
        size = function() return #entries end,
        get = function(_, index) return entries[index + 1] end,
    }
    local player = {
        isDead = function() return false end,
        isOnFire = function() return false end,
        getCell = function() return { getZombieList = function() return list end } end,
        getX = function() return 0 end,
        getY = function() return 0 end,
        getZ = function() return 0 end,
    }

    now, speed, multiplier = 1000, 3, 20
    ProjectViewpointQOL.updateFastForwardKeepAlive(player)
    assert(speed == (shouldBlock and 1 or 3), label .. ": unexpected game speed " .. speed)
    assert(multiplier == (shouldBlock and 1 or 20), label .. ": unexpected multiplier " .. multiplier)

    blocked = nil
    ViewpointQOLSpeed = { setBlocked = function(value) blocked = value end }
    now, speed = 1200, 3
    ProjectViewpointQOL.updateFastForwardKeepAlive(player)
    assert(blocked == shouldBlock, label .. ": unexpected ZombieBuddy speed-keeper block")
    ViewpointQOLSpeed = nil
end

check("allied NPC", { ally }, false)
check("legacy roster NPC", { zombie({ livingSurvivorId = "legacy" }) }, false)
check("another mod's companion", { otherCompanion }, false)
check("hostile NPC", { ally, hostile }, true)
check("real zombie", { ally, ordinary }, true)
