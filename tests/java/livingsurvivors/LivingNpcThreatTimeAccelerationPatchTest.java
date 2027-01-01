package livingsurvivors;

import me.zed_0xff.zombie_buddy.Patch;
import me.zed_0xff.zombie_buddy.PatchEngine;

public final class LivingNpcThreatTimeAccelerationPatchTest {
    private LivingNpcThreatTimeAccelerationPatchTest() {
    }

    public static void main(String[] args) {
        Patch patch = LivingNpcThreatTimeAccelerationPatch.class.getAnnotation(Patch.class);
        check(patch != null, "the ZombieBuddy patch annotation must be present");
        check("zombie.characters.IsoPlayer".equals(patch.className()), "patch must target IsoPlayer");
        check("updateLOS".equals(patch.methodName()), "patch must run around updateLOS");
        check(patch.isAdvice(), "patch must use Advice entry and exit hooks");
        check(hasAdviceHook(Patch.OnEnter.class), "entry hook must be present");
        check(hasAdviceHook(Patch.OnExit.class), "exit hook must be present");
        check(PatchEngine.collectPatches("livingsurvivors", LivingNpcThreatTimeAccelerationPatch.class.getClassLoader())
                .contains(LivingNpcThreatTimeAccelerationPatch.class),
                "ZombieBuddy must discover the advice in the mod package");

        check(shouldRestore(2, 1, true, false), "shell-only LOS reset must restore 5x speed");
        check(shouldRestore(3, 1, true, false), "shell-only LOS reset must restore 20x speed");
        check(shouldRestore(4, 1, true, false), "shell-only LOS reset must restore 40x speed");
        check(!shouldRestore(1, 1, true, false), "normal speed must stay normal");
        check(!shouldRestore(2, 2, true, false), "speed must stay unchanged when LOS did not reset it");
        check(!shouldRestore(2, 1, false, false), "the patch must not restore without a nearby shell");
        check(!shouldRestore(2, 1, true, true), "a real nearby zombie must keep the native speed lock");

        System.out.println("NPC threat time-acceleration patch tests passed");
    }

    private static boolean shouldRestore(int before, int after, boolean shell, boolean realZombie) {
        return LivingNpcThreatTimeAccelerationPatch.shouldRestoreGameSpeed(before, after, shell, realZombie);
    }

    private static boolean hasAdviceHook(Class<? extends java.lang.annotation.Annotation> annotation) {
        for (java.lang.reflect.Method method : LivingNpcThreatTimeAccelerationPatch.class.getDeclaredMethods()) {
            if (method.isAnnotationPresent(annotation)) {
                return true;
            }
        }
        return false;
    }

    private static void check(boolean condition, String message) {
        if (!condition) {
            throw new AssertionError(message);
        }
    }
}
