"""Author and bake the striker's in-place steps in metres, facing Blender -Y."""

import math

import bpy
from mathutils import Euler, Matrix, Vector

from rig import SIDES


# End frame inclusive, loop, touches (side, frame), plants (side, first, release).
CLIPS = {
    "Idle": (120, True, [], [("L", 0, 120), ("R", 0, 120)]),
    "Dribble": (44, True, [("R", 0), ("L", 22)], [("L", 0, 8), ("R", 22, 30)]),
    "SprintStart": (30, False, [("R", 12)], [("L", 4, 15)]),
    "SprintDribble": (60, True, [("R", 0), ("L", 30)], [("L", 0, 6), ("R", 30, 36)]),
    "CutLeft": (36, False, [("R", 16)], [("L", 8, 22)]),
    "CutRight": (36, False, [("L", 16)], [("R", 8, 22)]),
}


def arc(frame, keys, plant_speed=None):
    """Cubic interpolation without overshooting the heights of the keyed soles."""
    i = next(i for i in range(1, len(keys)) if frame <= keys[i][0])
    a, b = keys[i-1], keys[i]
    span = b[0] - a[0]
    t = (frame - a[0]) / span

    def slope(j, k):
        # Both ends of a plant need the same velocity as the ground. This
        # keeps the support linear and the approach/release tangents continuous.
        if plant_speed is not None and k == 2 and keys[j][3] == 0:
            return -plant_speed/60
        if j == 0 or j == len(keys)-1:
            return 0
        left, mid, right = keys[j-1:j+2]
        u = (mid[k]-left[k]) / (mid[0]-left[0])
        v = (right[k]-mid[k]) / (right[0]-mid[0])
        return 2*u*v/(u+v) if u*v > 0 else 0

    return tuple(a[k] + (b[k]-a[k])*t*t*(3-2*t)
                 + span*t*(1-t)*((1-t)*slope(i-1, k)-t*slope(i, k))
                 for k in range(1, len(a)))


def step(frame, sprint):
    """Ankle width, forward reach, sole clearance, toe-down pitch, outward yaw.

    The support segment is linear so playing at speed/reference cancels every
    millimetre of backward travel. The other leg runs half a cycle ahead.
    """
    if sprint:
        if frame <= 6:
            return .134, .29-.10*frame, 0, 0, 4
        return arc(frame, [
            (6, .134, -.31, 0, 0, 4), (9, .14, -.426, .03, 41, 5),
            (14, .14, -.395, .205, 64, 7), (19, .128, -.215, .262, 53, 8),
            (25, .114, .142, .197, 17, 16), (30, .104, .435, .124, 1, 31),
            (33, .117, .465, .135, -6, 25), (38, .143, .08, .098, 12, 8),
            (44, .142, -.342, .135, 47, 5), (49, .12, -.33, .237, 55, 3),
            (54, .118, .054, .192, 26, 3), (58, .133, .382, .045, -8, 4),
            (60, .134, .29, 0, 0, 4),
        ], plant_speed=6)
    if frame <= 8:
        return .135, .11-.035*frame, 0, 0, 6
    return arc(frame, [
        (8, .135, -.17, 0, 0, 6), (12, .14, -.267, .025, 26, 6),
        (16, .136, -.178, .085, 33, 10), (19, .115, -.004, .097, 14, 22),
        (22, .101, .145, .079, 2, 32), (25, .107, .202, .071, -2, 28),
        (30, .14, .09, .026, 0, 9), (36, .14, -.113, .012, 11, 5),
        (39, .133, -.022, .057, 17, 6), (42, .132, .154, .03, -4, 6),
        (44, .135, .11, 0, 0, 6),
    ], plant_speed=2.1)


def targets(name, f):
    """Return body controls and two foot trajectories. Body channels are
    lateral shift, pelvis height, yaw, spine lean, bank, arm drive and spread.
    """
    if name == "Idle":
        wave = math.tau*f/120
        body = (.012*math.cos(wave), .698+.004*math.sin(wave), 0,
                4-math.sin(wave), math.cos(wave), 2*math.sin(wave), -8)
        return body, (.157, .02, 0, 0, 8), (.157, -.02, 0, 0, 8)

    if name in ("Dribble", "SprintDribble"):
        sprint = name == "SprintDribble"
        period = CLIPS[name][0]
        wave = math.tau*(f-4)/period
        drive = math.cos(wave)
        compression = math.cos(2*wave)
        height = .665-.07*compression if sprint else .651-.031*compression
        body = (.021*drive, height, drive*(8 if sprint else 5),
                (21 if sprint else 11)+2*compression, -3*drive,
                (47 if sprint else 29)*drive, -4)
        return body, step(f % period, sprint), step((f+period//2) % period, sprint)

    if name == "SprintStart":
        # Carry the push through to the exact frame used on entering the sprint.
        if f >= 24:
            return targets("SprintDribble", f-12)
        body, left, right = targets("SprintDribble", 12)
        return (
            arc(f, [(0, -.02, .66, -7, 10, 2, -26, -5), (6, .011, .608, 1, 17, -1, 14, 0),
                    (13, .036, .58, 10, 29, -5, 51, 4), (18, .02, .662, 7, 25, -3, 43, -1),
                    (24, *body)]),
            arc(f, [(0, .124, .195, .075, 4, 8), (4, .136, .285, 0, 0, 6),
                    (15, .136, -.32, 0, 0, 6), (19, .14, -.431, .067, 47, 4),
                    (24, *left)], plant_speed=3.3),
            arc(f, [(0, .13, -.23, .03, 22, 5), (6, .126, -.175, .121, 40, 11),
                    (12, .102, .21, .094, 2, 33), (16, .119, .399, .123, -5, 24),
                    (20, .144, .173, .106, 8, 11), (24, *right)]),
        )

    # Cut left. Sink over a wide plant, open the other boot, sweep across,
    # then drive off the support leg. The right cut mirrors the solved pose.
    return (
        arc(f, [(0, -.019, .658, -5, 11, -2, -26, -5), (8, .024, .607, -9, 14, 4, -11, 8),
                (14, .067, .557, -3, 17, 9, 19, 19), (19, .086, .564, 18, 15, 14, 31, 15),
                (25, .098, .616, 31, 12, 12, 12, 8), (36, .051, .644, 21, 12, 5, -24, 0)]),
        arc(f, [(0, .132, -.157, .025, 14, 7), (5, .19, .186, .058, 2, 18),
                (8, .216, .188, 0, 0, 24), (22, .216, -.267, 0, 0, 24),
                (27, .238, -.196, .095, 34, 39), (32, .324, .008, .106, 16, 47),
                (36, .344, .112, .034, 1, 39)], plant_speed=1.95),
        arc(f, [(0, .135, .104, 0, 0, 6), (6, .156, -.093, .009, 12, 8),
                (11, .317, .054, .101, 19, 36), (16, .212, .29, .117, 1, 14),
                (20, .006, .324, .137, -3, -10), (25, .032, .16, .056, 3, -24),
                (30, .085, .044, 0, 0, -29), (36, .142, -.139, .021, 17, -17)]),
    )


def rotation(x, y=0, z=0):
    return Euler(tuple(map(math.radians, (x, y, z)))).to_quaternion()


def solve(name, frame, bones, soles):
    """Analytic two-link solve in armature space, without bone translation or scaling."""
    body, left, right = targets(name, frame)
    lateral, height, yaw, lean, bank, drive, spread = body
    hips = rotation(0, 0, yaw)
    rotations = {
        "Hips": hips, "Spine": rotation(lean*.55, bank*.55, -drive*.24),
        "Chest": rotation(lean*.45, bank*.45, -drive*.21),
        "Head": rotation(-lean*.62, -bank*.54, drive*.32),
    }
    legs = []
    pelvis = bones["Hips"].head_local
    for (sign, side), path in zip(SIDES, (left, right)):
        swing = sign*drive
        elbow = 19 if name == "Idle" else 52+abs(drive)*.53-swing*.19
        rotations["UpperArm"+side] = rotation(7-lean-swing, -sign*spread, -sign*8)
        rotations["LowerArm"+side] = rotation(-elbow, 0, -sign*5)
        thigh = bones["UpperLeg"+side]
        shin = bones["LowerLeg"+side]
        x, reach, clearance, pitch, turn = path
        foot = rotation(pitch, 0, sign*turn)
        ground = min((foot @ point).z for point in soles[side])
        ankle = Vector((sign*x, -reach, clearance-ground))
        hip = Vector((lateral, 0, 0)) + hips @ (thigh.head_local-pelvis)
        # Keep the knee slightly flexed even at full extension.
        radius = thigh.length + shin.length - .004
        height = min(height, ankle.z + math.sqrt(radius**2 - (ankle-hip).xy.length_squared))
        legs.append((side, thigh, shin, hip, ankle, foot, rotation(0, 0, sign*turn*.55)))

    for side, thigh, shin, hip, ankle, foot, swivel in legs:
        hip.z += height
        delta = ankle-hip
        axis = delta.normalized()
        pole = swivel @ Vector((0, -1, 0))
        bend = (pole - axis*pole.dot(axis)).normalized()
        along = (thigh.length**2 - shin.length**2 + delta.length_squared)/(2*delta.length)
        knee = hip + axis*along + bend*math.sqrt(thigh.length**2-along**2)
        upper = (swivel @ (thigh.tail_local-thigh.head_local)).rotation_difference(knee-hip) @ swivel
        lower = (swivel @ (shin.tail_local-shin.head_local)).rotation_difference(ankle-knee) @ swivel
        rotations["UpperLeg"+side] = hips.inverted() @ upper
        rotations["LowerLeg"+side] = upper.inverted() @ lower
        rotations["Foot"+side] = lower.inverted() @ foot

    shift = Vector((lateral, 0, height)) - pelvis
    if name == "CutRight":
        mirror = Matrix.Diagonal((-1, 1, 1))
        rotations = {bpy.utils.flip_name(key): (mirror @ q.to_matrix() @ mirror).to_quaternion()
                     for key, q in rotations.items()}
        shift = mirror @ shift
    return shift, rotations


def shoe_geometry(player, bones):
    """Measure the forefoot sides, most forward tip and bottom centre at bind."""
    parts = {part.name: part for part in player.parts}
    offsets, soles = {}, {}
    for sign, side in SIDES:
        foot = bones["Foot"+side]
        sole = [v.co.copy() for v in parts["Sole"+side].data.vertices]
        soles[side] = [point-foot.head_local for point in sole]
        # The widest rim overlaps the sole. Measure the exposed upper instead.
        rim = max(p.z for p in sole)
        forefoot = [v.co for v in parts["Footwear"+side].data.vertices
                    if v.co.y < -.12 and v.co.z > rim]
        bottom = min(p.z for p in sole)
        front = min(p.y for p in sole)
        base = [p for p in sole if p.z == bottom]
        tip = [p for p in sole if abs(p.y-front) < .00001]
        points = {
            "inside": min(forefoot, key=lambda p: sign*p.x),
            "outside": max(forefoot, key=lambda p: sign*p.x),
            "toe": sum(tip, Vector())/len(tip),
            "sole": sum(base, Vector())/len(base),
        }
        # glTF changes world axes only. The joint-local basis survives export.
        inverse = foot.matrix_local.inverted()
        offsets[side[1]] = {key: list(inverse @ point) for key, point in points.items()}
    return offsets, soles


def read_markers(action, armature, offsets, loop):
    """Read the actual baked Action at 1x, with no NLA time remapping."""
    scene = bpy.context.scene
    start, end = map(int, action.frame_range)
    span = end-start
    contacts, locks, starts, speeds = [], [], {}, []
    for marker in sorted(action.pose_markers, key=lambda m: m.frame):
        kind, foot, event = marker.name.split(".")
        phase = (marker.frame-start)/span
        scene.frame_set(marker.frame)
        matrix = armature.pose.bones["Foot."+foot].matrix
        if kind == "Touch":
            surface = event.lower()
            x, y, z = matrix @ Vector(offsets[foot][surface])
            contacts.append(dict(foot=foot, surface=surface, phase=phase, shoe=[x, z, -y]))
        else:
            sole = matrix @ Vector(offsets[foot]["sole"])
            if event == "Start":
                starts[foot] = marker.frame, sole.y
            else:
                first, y = starts.pop(foot)
                speeds.append((sole.y-y)*scene.render.fps/(marker.frame-first))
                locks.append(dict(foot=foot, startPhase=(first-start)/span, endPhase=phase))
    if starts:
        raise ValueError(f"Missing plant release in {action.name}")
    # Quantize at 1 mm/s to discard single-precision FK noise over short plants.
    speed = round(sum(speeds)/len(speeds), 3)
    return dict(schemaVersion=1, clip=action.name, loop=loop, sourceFps=scene.render.fps,
                startFrame=0, endFrame=span, referenceSpeedMps=speed,
                cycleDistanceM=round(speed*span/scene.render.fps, 4) if loop else 0,
                contacts=contacts, footLocks=locks)


def bake_dribble(player, armature) -> dict:
    scene = bpy.context.scene
    bones = armature.data.bones
    offsets, soles = shoe_geometry(player, bones)
    axes = {bone.name: bone.matrix_local.to_quaternion() for bone in bones}
    animation = armature.animation_data_create()
    clips = {}
    for name, (end, loop, touches, plants) in CLIPS.items():
        action = bpy.data.actions.new(name)
        action.use_fake_user = True
        animation.action = action
        for side, frame in touches:
            action.pose_markers.new(f"Touch.{side}.Inside").frame = frame
        for side, first, release in plants:
            action.pose_markers.new(f"Plant.{side}.Start").frame = first
            action.pose_markers.new(f"Plant.{side}.End").frame = release
        for frame in range(end+1):
            shift, rotations = solve(name, frame % end if loop else frame, bones, soles)
            hips = armature.pose.bones["Hips"]
            hips.location = axes["Hips"].inverted() @ shift
            hips.keyframe_insert(data_path="location", frame=frame, group="Hips")
            for key, q in rotations.items():
                joint = armature.pose.bones[key]
                joint.rotation_mode = 'QUATERNION'
                joint.rotation_quaternion = axes[key].inverted() @ q @ axes[key]
                joint.keyframe_insert(data_path="rotation_quaternion", frame=frame, group=key)
        clips[name] = read_markers(action, armature, offsets, loop)
    animation.action = bpy.data.actions["Dribble"]
    scene.frame_start = 0
    scene.frame_end = clips["Dribble"]["endFrame"] - 1
    scene.frame_set(0)
    return dict(schemaVersion=1, clips=clips, offsets=offsets)
