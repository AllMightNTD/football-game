"""In-place football actions for the 58-bone anatomical rig. Metres, Z up, facing -Y, player left on +X."""

from __future__ import annotations

import math
from typing import Any

import bpy
from mathutils import Euler, Quaternion, Vector

from rig import FINGERS, PHALANGES, SIDES

Rotations = dict[str, Quaternion]


def pulse(t: float, start: float, peak: float, end: float) -> float:
    """Ease into an accent and back out. Times are fractions of the cycle."""
    if not start < t < end:
        return 0.0
    u = (t - start) / (peak - start) if t < peak else (end - t) / (end - peak)
    return u * u * (3.0 - 2.0 * u)


def cycle(t: float, keys: list[float]) -> float:
    """Periodic Catmull-Rom interpolation, with equal tangents at the seam."""
    f = (t % 1.0) * len(keys)
    i = int(f)
    u = f - i
    a, b, c, d = (keys[(i + j) % len(keys)] for j in (-1, 0, 1, 2))
    return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)))


def pose(name: str, t: float) -> tuple[Rotations, Vector]:
    """Angular offsets in rest axes for all 58 bones, plus lateral, forward and flight displacement."""
    r: dict[str, tuple[float, float, float]] = {}
    lateral = forward = air = 0.0
    wave = math.tau * t
    lean = twist = roll = 0.0
    scarf = 0.0
    finger_curl = 18.0
    jaw_open = 0.4 + 0.4 * math.sin(wave)  # tiny non-zero breathing variance -> always LINEAR glTF track!

    def arm(side: str, swing: float, spread: float, elbow: float, turn: float = 0.0) -> None:
        sign = 1 if side == ".L" else -1
        # MPFB2 bind pose is a 41-degree A-pose; drop arms -20 deg so idle/run arms hang naturally without clipping hips!
        adj_spread = spread - 20.0
        r["Shoulder" + side] = (swing * 0.08, -sign * (adj_spread * 0.14), -sign * turn * 0.10)
        r["UpperArm" + side] = (swing, -sign * adj_spread, -sign * turn)
        r["LowerArm" + side] = (-elbow, 0.0, 0.0)

    def leg(side: str, thigh: float, knee: float, pitch: float = 0.0,
            spread: float = 0.0, turn: float = 0.0) -> None:
        sign = 1 if side == ".L" else -1
        r["UpperLeg" + side] = (thigh, -sign * spread, sign * turn)
        r["LowerLeg" + side] = (knee, 0.0, 0.0)
        r["Foot" + side] = (pitch - thigh - knee, 0.0, 0.0)

    for sign, side in SIDES:
        leg(side, -5.0, 10.0)
        arm(side, 4.0, -7.0, 17.0)

    if name == "idle":
        breath = math.sin(wave)
        lean = 3.0 - 1.8 * breath
        roll = 1.2 * math.cos(wave)
        lateral = 0.011 * math.cos(wave)
        finger_curl = 16.0 + 4.5 * breath
        r["Head"] = (-2.0 + 2.0 * breath, -roll, 6.0 * math.sin(wave - 0.6))
        scarf = 7.0 * math.sin(wave - 0.9)
        for sign, side in SIDES:
            leg(side, -5.0 + 1.5 * breath, 10.0 - 3.0 * breath)
            arm(side, 4.0 + sign * 2.0 * breath, -3.0 + 2.0 * breath, 22.0 + 3.0 * math.cos(wave))

    elif name in ("run", "sprint"):
        fast = name == "sprint"
        lean = (21.0 if fast else 10.0) + 2.0 * math.cos(2 * wave)
        twist = (13.0 if fast else 9.0) * math.cos(wave)
        roll = -3.0 * math.sin(wave)
        lateral = 0.022 * math.sin(wave + 0.4)
        finger_curl = (44.0 if fast else 30.0) + 5.0 * math.sin(wave)
        scarf = (42.0 if fast else 23.0) + 12.0 * math.sin(2 * wave - 0.9)
        jaw_open = 2.5 + 1.5 * math.sin(2 * wave) if fast else 1.0 + 0.8 * math.sin(wave)
        for sign, side in SIDES:
            u = t if sign > 0 else t + 0.5
            thigh = cycle(u, [-30, -27, -6, 18, 24, 4, -39, -62])
            knee = cycle(u, [21, 44, 34, 19, 39, 89, 104, 65])
            foot = cycle(u, [-8, 0, 6, 31, 57, 64, 42, 4])
            if fast:
                thigh *= 1.18
                knee *= 1.10
                foot += cycle(u, [2, 0, 4, 5, 6, 8, 4, 0])
            leg(side, thigh, knee, foot)
            swing = math.cos(math.tau * (u + 0.07))
            arm(side, 18.0 + (51.0 if fast else 37.0) * swing - lean, -3.0, 70.0 - 14.0 * swing, 11.0)
        air = (0.046 if fast else 0.030) * pulse((2 * t) % 1.0, 0.68, 0.85, 1.0)

    elif name in ("kick", "pass"):
        power = name == "kick"
        wind = pulse(t, 0.0, 0.30, 0.55)
        drive = pulse(t, 0.29, 0.60, 1.0)
        snap = pulse(t, 0.32, 0.46, 0.57)
        plant = pulse(t, 0.0, 0.43, 1.0)
        lean = (10.0 * wind + 8.0 * drive) if power else 3.0 * plant
        twist = (19.0 if power else 9.0) * (drive - wind)
        roll = (10.0 if power else 4.0) * plant
        finger_curl = 18.0 + (30.0 if power else 14.0) * drive
        scarf = 12.0 * wind + 26.0 * drive
        leg(".L", -5.0 - 8.0 * plant, 10.0 + 18.0 * plant, spread=(-7.0 if power else -5.0) * plant)
        thigh = -5.0 + (34.0 if power else 18.0) * wind - (76.0 if power else 42.0) * drive
        knee = 10.0 + (73.0 if power else 43.0) * wind + 24.0 * snap + 6.0 * drive
        leg(".R", thigh, knee, 47.0 * wind + (3.0 if power else -12.0) * drive,
            6.0 * plant, (5.0 if power else 34.0) * plant)
        arm(".L", 4.0 - 31.0 * wind + 23.0 * drive, -7.0 + 48.0 * plant, 17.0 + 14.0 * wind)
        arm(".R", 4.0 + 26.0 * wind - 34.0 * drive, -7.0 + 24.0 * plant, 17.0 + 28.0 * drive)
        r["Head"] = (10.0 * plant, -roll * 0.45, -twist * 0.7)

    elif name == "dive":
        crouch = pulse(t, 0.0, 0.19, 0.42) + pulse(t, 0.54, 0.76, 1.0)
        reach = pulse(t, 0.16, 0.48, 0.87)
        forward = 0.47 * reach - 0.082 * crouch
        lateral = 0.08 * reach
        lean = 23.0 * crouch + 71.0 * reach
        roll = 6.0 * reach
        twist = -8.0 * reach
        finger_curl = 18.0 - 15.0 * reach
        scarf = 22.0 * reach + 12.0 * crouch
        leg(".L", -5.0 - 35.0 * crouch - 91.0 * reach, 10.0 + 62.0 * crouch + 104.0 * reach)
        leg(".R", -5.0 - 35.0 * crouch + 52.0 * reach, 10.0 + 62.0 * crouch + 30.0 * reach, 73.0 * reach)
        for sign, side in SIDES:
            arm(side, 4.0 + 12.0 * crouch - 147.0 * reach, -7.0 + 19.0 * reach, 17.0 + 23.0 * crouch - 11.0 * reach)
        r["Head"] = (-34.0 * reach, 0.0, 5.0 * reach)

    elif name == "celebrate":
        crouch = pulse(t, 0.0, 0.16, 0.34) + 0.8 * pulse(t, 0.57, 0.69, 0.90)
        up = pulse(t, 0.12, 0.41, 0.93)
        jump = max(0.0, 1.0 - ((t - 0.45) / 0.16) ** 2)
        lean = 17.0 * crouch - 7.0 * up
        twist = 7.0 * math.sin(wave) * up
        air = 0.16 * jump
        finger_curl = 18.0 + 46.0 * up
        scarf = 14.0 * up + 16.0 * jump
        jaw_open = 8.5 * up + 0.4 * math.sin(wave)
        for sign, side in SIDES:
            leg(side, -5.0 - 33.0 * crouch - 9.0 * jump, 10.0 + 63.0 * crouch + (36.0 + 14.0 * sign) * jump, 22.0 * jump, 6.0 * jump)
            arm(side, 4.0 + 17.0 * crouch - 13.0 * up, -7.0 + 111.0 * up, 17.0 + 13.0 * crouch + 4.0 * up)

    elif name == "hit":
        recoil = pulse(t, 0.0, 0.23, 0.72)
        settle = pulse(t, 0.31, 0.60, 1.0)
        forward = -0.097 * recoil
        lean = -21.0 * recoil + 11.0 * settle
        twist = -9.0 * recoil
        roll = -4.0 * recoil
        finger_curl = 14.0 + 20.0 * recoil
        scarf = -12.0 * recoil + 21.0 * settle
        r["Head"] = (-7.0 * recoil + 4.0 * settle, 0.0, 12.0 * recoil)
        for sign, side in SIDES:
            leg(side, -5.0 - 19.0 * recoil - 11.0 * settle, 10.0 + 25.0 * recoil + 23.0 * settle)
            arm(side, 4.0 - 23.0 * recoil, -7.0 + 26.0 * recoil, 17.0 + 45.0 * recoil)
    else:
        raise ValueError("Unknown action: " + name)

    # Distribute torso flexion smoothly across Spine -> Spine1 -> Spine2 -> Chest (4-segment athletic S-curve!)
    r["Spine"] = (lean * 0.22, roll * 0.22, twist * 0.20)
    r["Spine1"] = (lean * 0.26, roll * 0.26, twist * 0.26)
    r["Spine2"] = (lean * 0.28, roll * 0.28, twist * 0.28)
    r["Chest"] = (lean * 0.24, roll * 0.24, twist * 0.26)
    r.setdefault("Head", (-lean * 0.65, -roll * 0.55, -twist * 0.72))
    r["Jaw"] = (jaw_open, 0.0, 0.0)
    # Subtle lifelike gaze scanning on eyes
    eye_yaw = 2.5 * math.sin(wave)
    r["Eye.L"] = (0.0, 0.0, eye_yaw)
    r["Eye.R"] = (0.0, 0.0, eye_yaw)
    r["Scarf.Tail"] = (scarf, 9.0 * math.sin(wave - 0.7), -twist)

    # Progressive natural 3-phalanx finger curls across all 30 finger bones!
    phalanx_weights = (0.42, 0.62, 0.45)
    for sign, side in SIDES:
        for idx, fname in enumerate(FINGERS):
            for p_idx, ph in enumerate(PHALANGES):
                pw = phalanx_weights[p_idx]
                if fname == "Thumb":
                    r[f"{fname}{ph}{side}"] = (0.0, sign * finger_curl * 0.28 * pw, sign * finger_curl * 0.36 * pw)
                else:
                    c = finger_curl * (0.86 + idx * 0.08) * pw
                    r[f"{fname}{ph}{side}"] = (0.0, 0.0, sign * c)

    return {
        key: Euler(tuple(map(math.radians, angles)), 'XYZ').to_quaternion()
        for key, angles in r.items()
    }, Vector((lateral, -forward, air))


def bake(height: float, rig: bpy.types.Object, spec: dict[str, Any]) -> None:
    """Key every sample including the duplicated endpoint for glTF LINEAR interpolation."""
    scene = bpy.context.scene
    scene.render.fps = spec["fps"]
    scene.frame_start = 0
    scene.frame_end = spec["clips"]["idle"]["frames"] - 1
    bones = rig.pose.bones
    axes = {b.name: b.bone.matrix_local.to_quaternion() for b in bones}
    for b in bones:
        b.rotation_mode = 'QUATERNION'

    # Read exact bottom sole vertices from Shoe.L / Shoe.R so ground contact never dips below z = 0!
    soles = {}
    for _, side in SIDES:
        shoe_obj = bpy.data.objects["Shoe" + side]
        soles[side] = [v.co.copy() for v in shoe_obj.data.vertices if v.co.z < 0.025]

    def support(rotations: Rotations, side: str) -> tuple[Vector, float]:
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
        planted = support(pose(name, 0.0)[0], ".L")[0]
        for frame in range(frames + 1):
            rotations, shift = pose(name, (frame % frames) / frames)
            shift *= height / 1.75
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
