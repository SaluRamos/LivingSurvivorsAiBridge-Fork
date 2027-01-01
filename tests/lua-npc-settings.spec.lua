local luaDir = ...
local save = {}
LivingSurvivorData = { getSaveRoot = function() return save end }
LivingRoster = {
    getNpcs = function() return {} end,
    legacyNpcSettings = {
        npcSocial = { enabled = false, minIntervalMinutes = 4, chancePerAttempt = 0 },
        llmActionSwitches = { EAT = false },
    },
}
package.loaded.LivingSurvivorData = LivingSurvivorData
package.loaded.LivingRoster = LivingRoster
local function loadSettings()
    dofile(luaDir .. "/client/LivingNpcSettings.lua")
    package.loaded.LivingNpcSettings = LivingNpcSettings
    return LivingNpcSettings.get()
end

local migrated = loadSettings()
assert(migrated.npcSocial.enabled == false and migrated.npcSocial.chancePerAttempt == 0)
assert(migrated.npcSocial.minIntervalMinutes == 4 and migrated.npcSocial.maxIntervalMinutes == 20)
assert(migrated.llmActionSwitches.EAT == false and migrated.llmActionSwitches.FISH == true)

LivingNpcSettings.save({
    npcSocial = { enabled = true, minIntervalMinutes = 6, maxIntervalMinutes = 2 },
    llmActionSwitches = { EAT = false, TREAT_INJURIES = false },
})
local reloaded = loadSettings()
assert(reloaded.npcSocial.enabled == true)
assert(reloaded.npcSocial.minIntervalMinutes == 6 and reloaded.npcSocial.maxIntervalMinutes == 6)

dofile(luaDir .. "/client/LivingNpcActionDispatcher.lua")
assert(LivingNpcActionDispatcher.apply("npc", "EAT", {}) == false)
assert(LivingNpcActionDispatcher.apply("npc", "HEAL", {}) == false)
local changed = false
LivingWorldNPC = {
    setNpcActivityEnabled = function(id, activity, enabled)
        changed = id == "npc" and activity == "fishing" and enabled
        return changed
    end,
}
assert(LivingNpcActionDispatcher.apply("npc", "FISH", {}) == true and changed)
