"""In-place football actions for the 35-bone anatomical rig. Metres, Z up, facing -Y, player left on +X."""

from __future__ import annotations

import math
from typing import TYPE_CHECKING

import bpy
from mathutils import Euler, Quaternion, Vector

from rig import FINGERS, SIDES

if TYPE_CHECKING:
    from build_characters import Player

Rotations = dict[str, Quaternion]


def pulse(t: float, start: float, peak: float, end: float) -> float:
    """Ease into an accent and back out. Times are fractions of the cycle."""
    if not start < t < end:
        return 0.
    u = (t - start) / (peak - start) if t < peak else (end - t) / (end - peak)
    return u * u * (3 - 2 * u)


def cycle(t: float, keys: list[float]) -> float:
    """Periodic Catmull-Rom interpolation, with equal tangents at the seam."""
    f = (t % 1) * len(keys)
    i = int(f)
    u = f - i
    a, b, c, d = (keys[(i + j) % len(keys)] for j in (-1, 0, 1, 2))
    return b + .5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)))


def pose(name: str, t: float) -> tuple[Rotations, Vector]:
    """Angular offsets in rest axes, plus lateral, forward and flight displacement."""
    r = {}
    lateral = forward = air = 0.
    wave = math.tau * t
    lean = twist = roll = 0.
    scarf = 0.
    finger_curl = 18.0

    def arm(side: str, swing: float, spread: float, elbow: float, turn: float = 0) -> None:
        sign = 1 if side == ".L" else -1
        r["UpperArm" + side] = (swing, -sign * spread, -sign * turn)
        r["LowerArm" + side] = (-elbow, 0, 0)

    def leg(side: str, thigh: float, knee: float, pitch: float = 0,
            spread: float = 0, turn: float = 0) -> None:
        sign = 1 if side == ".L" else -1
        r["UpperLeg" + side] = (thigh, -sign * spread, sign * turn)
        r["LowerLeg" + side] = (knee, 0, 0)
        r["Foot" + side] = (pitch - thigh - knee, 0, 0)

    for sign, side in SIDES:
        leg(side, -5, 10)
        arm(side, 4, -7, 17)

    if name == "idle":
        breath = math.sin(wave)
        lean = 3 - 1.8 * breath
        roll = 1.2 * math.cos(wave)
        lateral = .011 * math.cos(wave)
        finger_curl = 16 + 4 * breath
        r["Head"] = (-2 + 2 * breath, -roll, 6 * math.sin(wave - .6))
        scarf = 7 * math.sin(wave - .9)
        for sign, side in SIDES:
            leg(side, -5 + 1.5 * breath, 10 - 3 * breath)
            arm(side, 3 + sign * 2 * breath, -7 + 2 * breath, 16 + 3 * math.cos(wave))

    elif name in ("run", "sprint"):
        fast = name == "sprint"
        lean = (21 if fast else 10) + 2 * math.cos(2 * wave)
        twist = (13 if fast else 9) * math.cos(wave)
        roll = -3 * math.sin(wave)
        lateral = .022 * math.sin(wave + .4)
        finger_curl = (42 if fast else 30) + 4.5 * math.sin(wave)
        scarf = (42 if fast else 23) + 12 * math.sin(2 * wave - .9)
        for sign, side in SIDES:
            u = t if sign > 0 else t + .5
            thigh = cycle(u, [-30, -27, -6, 18, 24, 4, -39, -62])
            knee = cycle(u, [21, 44, 34, 19, 39, 89, 104, 65])
            foot = cycle(u, [-8, 0, 6, 31, 57, 64, 42, 4])
            if fast:
                thigh *= 1.18
                knee *= 1.1
                foot += cycle(u, [2, 0, 4, 5, 6, 8, 4, 0])
            leg(side, thigh, knee, foot)
            swing = math.cos(math.tau * (u + .07))
            arm(side, 18 + (51 if fast else 37) * swing - lean, -3, 70 - 14 * swing, 11)
        air = (.046 if fast else .03) * pulse((2 * t) % 1, .68, .85, 1)

    elif name in ("kick", "pass"):
        power = name == "kick"
        wind = pulse(t, 0, .30, .55)
        drive = pulse(t, .29, .60, 1)
        snap = pulse(t, .32, .46, .57)
        plant = pulse(t, 0, .43, 1)
        lean = (10 * wind + 8 * drive) if power else 3 * plant
        twist = (19 if power else 9) * (drive - wind)
        roll = (10 if power else 4) * plant
        finger_curl = 18 + (28 if power else 14) * drive
        scarf = 12 * wind + 26 * drive
        leg(".L", -5 - 8 * plant, 10 + 18 * plant, spread=(-7 if power else -5) * plant)
        thigh = -5 + (34 if power else 18) * wind - (76 if power else 42) * drive
        knee = 10 + (73 if power else 43) * wind + 24 * snap + 6 * drive
        leg(".R", thigh, knee, 47 * wind + (3 if power else -12) * drive,
            6 * plant, (5 if power else 34) * plant)
        arm(".L", 4 - 31 * wind + 23 * drive, -7 + 48 * plant, 17 + 14 * wind)
        arm(".R", 4 + 26 * wind - 34 * drive, -7 + 24 * plant, 17 + 28 * drive)
        r["Head"] = (10 * plant, -roll * .45, -twist * .7)

    elif name == "dive":
        crouch = pulse(t, 0, .19, .42) + pulse(t, .54, .76, 1)
        reach = pulse(t, .16, .48, .87)
        forward = .47 * reach - .082 * crouch
        lateral = .08 * reach
        lean = 23 * crouch + 71 * reach
        roll = 6 * reach
        twist = -8 * reach
        finger_curl = 18 - 14 * reach
        scarf = 22 * reach + 12 * crouch
        leg(".L", -5 - 35 * crouch - 91 * reach, 10 + 62 * crouch + 104 * reach)
        leg(".R", -5 - 35 * crouch + 52 * reach, 10 + 62 * crouch + 30 * reach, 73 * reach)
        for sign, side in SIDES:
            arm(side, 4 + 12 * crouch - 147 * reach, -7 + 19 * reach, 17 + 23 * crouch - 11 * reach)
        r["Head"] = (-34 * reach, 0, 5 * reach)

    elif name == "celebrate":
        crouch = pulse(t, 0, .16, .34) + .8 * pulse(t, .57, .69, .90)
        up = pulse(t, .12, .41, .93)
        jump = max(0., 1 - ((t - .45) / .16) ** 2)
        lean = 17 * crouch - 7 * up
        twist = 7 * math.sin(wave) * up
        air = .16 * jump
        finger_curl = 18 + 44 * up
        scarf = 14 * up + 16 * jump
        r["Jaw"] = (8 * up, 0, 0)
        for sign, side in SIDES:
            leg(side, -5 - 33 * crouch - 9 * jump, 10 + 63 * crouch + (36 + 14 * sign) * jump, 22 * jump, 6 * jump)
            arm(side, 4 + 17 * crouch - 13 * up, -7 + 111 * up, 17 + 13 * crouch + 4 * up)

    elif name == "hit":
        recoil = pulse(t, 0, .23, .72)
        settle = pulse(t, .31, .60, 1)
        forward = -.097 * recoil
        lean = -21 * recoil + 11 * settle
        twist = -9 * recoil
        roll = -4 * recoil
        finger_curl = 14 + 18 * recoil
        scarf = -12 * recoil + 21 * settle
        r["Head"] = (-7 * recoil + 4 * settle, 0, 12 * recoil)
        for sign, side in SIDES:
            leg(side, -5 - 19 * recoil - 11 * settle, 10 + 25 * recoil + 23 * settle)
            arm(side, 4 - 23 * recoil, -7 + 26 * recoil, 17 + 45 * recoil)
    else:
        raise ValueError("Unknown action: " + name)

    # Distribute torso flexion smoothly across Spine -> Spine1 -> Chest
    r["Spine"] = (lean * .32, roll * .32, twist * .28)
    r["Spine1"] = (lean * .36, roll * .36, twist * .36)
    r["Chest"] = (lean * .32, roll * .32, twist * .36)
    r.setdefault("Head", (-lean * .65, -roll * .55, -twist * .72))
    r["Scarf.Tail"] = (scarf, 9 * math.sin(wave - .7), -twist)

    # Subtle natural finger curls on both hands
    for sign, side in SIDES:
        for idx, fname in enumerate(FINGERS):
            if fname == "Thumb":
                r[fname + side] = (0, sign * finger_curl * .35, sign * finger_curl * .45)
            else:
                # Progressive pinky-heavier natural curl
                c = finger_curl * (.88 + idx * .08)
                r[fname + side] = (0, 0, sign * c)

    return {key: Euler(tuple(map(math.radians, angles)), 'XYZ').to_quaternion()
            for key, angles in r.items()}, Vector((lateral, -forward, air))


def bake(player: Player, rig: bpy.types.Object, spec: dict) -> None:
    """Key every sample including the duplicated endpoint for glTF interpolation."""
    scene = bpy.context.scene
    scene.render.fps = spec["fps"]
    scene.frame_start = 0
    scene.frame_end = spec["clips"]["idle"]["frames"] - 1
    bones = rig.pose.bones
    axes = {b.name: b.bone.matrix_local.to_quaternion() for b in bones}
    for b in bones:
        b.rotation_mode = 'QUATERNION'
    soles = {side: [v.co.copy() for v in bpy.data.objects["Sole" + side].data.vertices]
             for _, side in SIDES}

    def support(rotations: Rotations, side: str) -> tuple[Vector, float]:
        """Forward kinematics at the sole vertices. Toes stay rigid relative to the foot."""
        hip, knee, ankle = (bones[j + side].bone.head_local for j in ("UpperLeg", "LowerLeg", "Foot"))
        thigh = rotations["UpperLeg" + side]
        shin = thigh @ rotations["LowerLeg" + side]
        foot = shin @ rotations["Foot" + side]
        pivot = hip + thigh @ (knee - hip) + shin @ (ankle - knee)
        return pivot, pivot.z + min((foot @ (v - ankle)).z for v in soles[side])

    anim = rig.animation_data_create()
    for name, settings in spec["clips"].items():
        action = bpy.data.actions.new(name)
        action.use_fake_user = True
        action["speed"] = settings["speed"]
        anim.action = action
        frames = settings["frames"]
        planted = support(pose(name, 0)[0], ".L")[0]
        for frame in range(frames + 1):
            rotations, shift = pose(name, (frame % frames) / frames)
            shift *= player.h / 1.75
            if name in ("kick", "pass"):
                rotations["Foot.L"] = (rotations["UpperLeg.L"] @ rotations["LowerLeg.L"]).inverted()
            ankle, left = support(rotations, ".L")
            _, right = support(rotations, ".R")
            shift.z -= min(left, right)
            if name in ("kick", "pass"):
                shift.x, shift.y = (planted - ankle).xy
            hips = bones["Hips"]
            hips.location = axes["Hips"].inverted() @ shift
            hips.keyframe_insert(data_path="location", frame=frame, group=hips.name)
            for key, delta in rotations.items():
                if key not in bones:
                    continue
                bone = bones[key]
                bone.rotation_quaternion = axes[key].inverted() @ delta @ axes[key]
                bone.keyframe_insert(data_path="rotation_quaternion", frame=frame, group=key)
    anim.action = bpy.data.actions["idle"]
    scene.frame_set(0)
