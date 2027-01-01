local luaDir = ...
package.loaded.LivingJSON = true
package.loaded.LivingRoster = true
package.loaded.LivingRelationshipEnums = true
LivingRoster = {
    normalizeScore = function(value, fallback) return value or fallback end,
    getNpcById = function(id) return { id = id } end,
}
local save = {}
ModData = { getOrCreate = function() return save end }
local hours = 23
getGameTime = function()
    return { getWorldAgeHours = function() return hours end }
end

dofile(luaDir .. "/shared/LivingSurvivorData.lua")
package.loaded.LivingSurvivorData = true
dofile(luaDir .. "/client/npc/LivingNpcHealth.lua")

local id = "nutrition-test"
local survivor = LivingSurvivorData.getOrCreateSurvivor(id)
LivingWorldNPC.setRealHungryEnabled(true)
LivingWorldNPC.updateNpcMetabolism({}, id)
hours = 24
local nutrition = LivingWorldNPC.updateNpcMetabolism({}, id)
assert(nutrition.calories < 0 and nutrition.calories > -2200)
assert(nutrition.carbohydrates < 0 and nutrition.proteins < 0 and nutrition.lipids < 0)

hours = 24 * 8
for _ = 1, 8 do
    nutrition = LivingWorldNPC.updateNpcMetabolism({}, id)
    hours = hours + 24
end
assert(nutrition.calories == -2200)
assert(nutrition.carbohydrates == -500 and nutrition.proteins == -500 and nutrition.lipids == -500)

assert(LivingWorldNPC.recordNpcNutritionIntake(id, {
    isNpcNutritionSnapshot = true,
    calories = 600, carbohydrates = 50, proteins = 30, lipids = 10,
}))
assert(nutrition.calories == -1600 and nutrition.dailyCalorieIntake == 600)
assert(nutrition.carbohydrates == -450 and nutrition.proteins == -470 and nutrition.lipids == -490)
assert(save.npcs[id].health.nutrition.calories == -1600)

LivingSurvivorData.Survivors = {}
local reloaded = LivingWorldNPC.getNpcNutrition(id)
assert(reloaded.calories == -1600 and reloaded.dailyCalorieIntake == 600)
assert(reloaded.carbohydrates == -450 and reloaded.proteins == -470 and reloaded.lipids == -490)
