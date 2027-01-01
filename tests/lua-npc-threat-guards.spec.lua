local combatPath = assert(arg[1], "LivingNpcCombat.lua path missing")
local activitiesPath = assert(arg[2], "LivingNpcActivities.lua path missing")

local playerUpdateCallback
Events = { OnPlayerUpdate = { Add = function(callback) playerUpdateCallback = callback end } }
require = function() return true end
LivingSurvivorData = {
    getOrCreateSurvivor = function()
        return { forceHostile = false, trustScore = 0.5 }
    end
}
LivingWorldNPC = {
    _internal = {},
    companions = {},
    isLivingSurvivorShell = function(character)
        return character and character.isShell == true
    end,
    isNpcForceHostile = function() return false end,
    hasLineOfSight = function() return true end
}

dofile(combatPath)
dofile(activitiesPath)
assert(type(LivingWorldNPC.installFriendlyNpcSleepThreatGuard) == "function")
assert(LivingWorldNPC.installFriendlyNpcSleepThreatGuard())
assert(type(playerUpdateCallback) == "function")

local square = {
    isCanSee = function() return true end,
    getRoom = function() return nil end
}

local function makeCharacter(x, y, isShell, id)
    return {
        x = x,
        y = y,
        z = 0,
        isShell = isShell == true,
        isDead = function() return false end,
        isFakeDead = function() return false end,
        getX = function(self) return self.x end,
        getY = function(self) return self.y end,
        getZ = function(self) return self.z end,
        getModData = function() return { livingSurvivorId = id } end,
        getCurrentSquare = function() return square end,
        getTarget = function(self) return self.target end
    }
end

local zombieList = {}
local currentCell = {
    getZombieList = function()
        return {
            size = function() return #zombieList end,
            get = function(_, index) return zombieList[index + 1] end
        }
    end,
    getGridSquare = function() return square end
}
getCell = function() return currentCell end

local function makePlayer()
    local numVisibleZombies = 1
    local veryCloseZombies = 1
    local chasingZombies = 1
    local unsupportedFieldWriteAttempts = 0
    local stats = setmetatable({
        getNumVisibleZombies = function() return numVisibleZombies end,
        getNumVeryCloseZombies = function() return veryCloseZombies end,
        getNumChasingZombies = function() return chasingZombies end,
        setNumVisibleZombies = function(_, value) numVisibleZombies = value end,
        setLastNumberChasingZombies = function(_, value) chasingZombies = value end,
        getUnsupportedFieldWriteAttempts = function() return unsupportedFieldWriteAttempts end
    }, {
        __newindex = function(_, key)
            if key == "lastVeryCloseZombies" then
                unsupportedFieldWriteAttempts = unsupportedFieldWriteAttempts + 1
                error("attempted index of non-table")
            end
            error("unexpected Stats field write: " .. tostring(key))
        end
    })
    local player = makeCharacter(0, 0, false, "player")
    player.getStats = function() return stats end
    player.getPlayerNum = function() return 0 end
    return player, stats
end

local function test(name, callback)
    local ok, err = pcall(callback)
    if not ok then error(name .. ": " .. tostring(err)) end
end

test("sleep threat guard uses supported Stats setters and avoids invalid Java-field writes", function()
    local player, stats = makePlayer()
    local ally = makeCharacter(1, 0, true, "ally")
    LivingWorldNPC.companions = { ally = ally }
    zombieList = { ally }

    playerUpdateCallback(player)
    assert(stats:getNumVisibleZombies() == 0, "visible zombie count should ignore the allied NPC shell")
    assert(stats:getNumVeryCloseZombies() == 1, "B42 exposes no Lua setter for the very-close counter")
    assert(stats:getNumChasingZombies() == 0, "chasing zombie count should ignore the allied NPC shell")
    assert(stats:getUnsupportedFieldWriteAttempts() == 0, "the hook must not assign an unexposed Java field")
end)

test("a distant NPC does not cause unrelated zombie counters to be rewritten", function()
    local player, stats = makePlayer()
    local ally = makeCharacter(20, 0, true, "ally")
    LivingWorldNPC.companions = { ally = ally }
    zombieList = { ally }

    playerUpdateCallback(player)
    assert(stats:getNumVisibleZombies() == 1)
    assert(stats:getNumVeryCloseZombies() == 1)
    assert(stats:getNumChasingZombies() == 1)
end)

test("real zombies remain a sleep and time-acceleration threat beside an NPC", function()
    local player, stats = makePlayer()
    local ally = makeCharacter(1, 0, true, "ally")
    local visibleZombie = makeCharacter(4, 0, false)
    visibleZombie.target = player
    local closeZombie = makeCharacter(2, 0, false)
    closeZombie.target = player
    LivingWorldNPC.companions = { ally = ally }
    zombieList = { ally, visibleZombie, closeZombie }

    playerUpdateCallback(player)
    assert(stats:getNumVisibleZombies() == 1, "the visible real zombie must remain counted, got " .. tostring(stats:getNumVisibleZombies()))
    assert(stats:getNumVeryCloseZombies() == 1, "the close counter remains owned by the game")
    assert(stats:getNumChasingZombies() == 1, "the real zombie targeting the player must remain counted")
end)

test("a following NPC gives up combat when outnumbered or when the player gets far away", function()
    assert(type(LivingWorldNPC.shouldDisengageZombieCombatForFollow) == "function")
    assert(LivingWorldNPC.shouldDisengageZombieCombatForFollow("follow", false, true, 5) == true,
        "following NPC should disengage when nearby zombies outnumber allies and the player is not fighting")
    assert(LivingWorldNPC.shouldDisengageZombieCombatForFollow("follow", false, false, 10.1) == true,
        "following NPC should disengage after the player moves beyond the follow threshold")
    assert(LivingWorldNPC.shouldDisengageZombieCombatForFollow("follow", false, false, 8) == false,
        "nearby player and even odds should preserve normal close-range defense")
    assert(LivingWorldNPC.shouldDisengageZombieCombatForFollow("follow", true, true, 5) == false,
        "NPC may still support the player while the player is actively fighting nearby")
    assert(LivingWorldNPC.shouldDisengageZombieCombatForFollow("aggressive_zombies", false, true, 20) == false,
        "the dedicated aggressive action must retain its own combat behavior")
end)

test("scavenge ignores nearby NPC shells but stops for nearby real zombies", function()
    local scavenger = makeCharacter(0, 0, true, "scavenger")
    local ally = makeCharacter(2, 0, true, "ally")
    LivingWorldNPC.companions = { scavenger = scavenger, ally = ally }
    zombieList = { scavenger, ally }
    assert(LivingWorldNPC.isZombieNearbyForScavenge(scavenger, 9) == false,
        "another nearby NPC shell must not be treated as a zombie threat")

    local realZombie = makeCharacter(2, 0, false)
    zombieList = { scavenger, ally, realZombie }
    assert(LivingWorldNPC.isZombieNearbyForScavenge(scavenger, 9) == true,
        "a real nearby zombie must still stop scavenging")
end)

print("NPC sleep, acceleration, and scavenge threat tests passed")
