# make_mannequin.py: renders one DRAPE shop-window mannequin with Blender (pip install bpy).
# Usage: python make_mannequin.py -- '{"out":"m-front.png","view":"front","hip":1,"waist":1,"bust":1,"thigh":1,"arm":1,"sh":1}'
# Body proportions are scale factors on the Classic (M) figure. Made for DRAPE, free to use in the app.
import bpy, bmesh, math, sys, json
from mathutils import Vector
P = json.loads(sys.argv[sys.argv.index('--')+1])
OUT = P['out']; view = P.get('view','front')
hip=P['hip']; waist=P['waist']; bust=P['bust']; thigh=P['thigh']; arm=P['arm']; sh=P['sh']; belly=P.get('belly',1.0)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bm_all = bmesh.new()
N = 64

def smooth_rings(rings, sub=10):
    out = []
    n = len(rings)
    for i in range(n-1):
        p0 = rings[max(i-1,0)]; p1 = rings[i]; p2 = rings[i+1]; p3 = rings[min(i+2,n-1)]
        for j in range(sub):
            t = j/sub; t2=t*t; t3=t2*t
            out.append(tuple(0.5*((2*b) + (-a+c)*t + (2*a-5*b+4*c-d)*t2 + (-a+3*b-3*c+d)*t3)
                             for a,b,c,d in zip(p0,p1,p2,p3)))
    out.append(rings[-1])
    return out

def loft(rings, caps=True):
    """rings: list of (x,y,z,rx,ry)"""
    rings = smooth_rings(rings)
    idx = []
    for (x,y,z,rx,ry) in rings:
        ring = []
        for k in range(N):
            a = 2*math.pi*k/N
            ring.append(bm_all.verts.new((x+rx*math.cos(a), y+ry*math.sin(a), z)))
        idx.append(ring)
    for i in range(len(idx)-1):
        for k in range(N):
            a,b = idx[i][k], idx[i][(k+1)%N]
            c,d = idx[i+1][(k+1)%N], idx[i+1][k]
            bm_all.faces.new((a,b,c,d))
    if caps:
        bm_all.faces.new(list(reversed(idx[0])))
        bm_all.faces.new(idx[-1])

def ellipsoid(c, r, rot=(0,0,0)):
    m = bmesh.new()
    bmesh.ops.create_uvsphere(m, u_segments=48, v_segments=32, radius=1.0)
    from mathutils import Matrix, Euler
    M = Matrix.Translation(c) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((r[0],r[1],r[2],1))
    bmesh.ops.transform(m, matrix=M, verts=m.verts)
    me = bpy.data.meshes.new('tmp'); m.to_mesh(me); m.free()
    bm_all.from_mesh(me); bpy.data.meshes.remove(me)

def lerp(a,b,t): return a+(b-a)*t

# ---- torso (z, rx, ry, yoff)
T = [
 (0.850, 0.118*hip, 0.090*hip, 0.016*hip),
 (0.885, 0.160*hip, 0.112*hip, 0.020*hip),
 (0.925, 0.176*hip, 0.120*hip, 0.018*hip),
 (0.975, 0.168*hip, 0.110*hip, 0.008*hip),
 (1.035, 0.146*lerp(hip,waist,0.5), 0.094*belly, -0.004),
 (1.095, 0.124*waist, 0.084*belly, -0.002),
 (1.150, 0.128*waist, 0.086, 0.000),
 (1.205, 0.136*bust, 0.092*bust, -0.002),
 (1.260, 0.142*bust, 0.098*bust, -0.004),
 (1.315, 0.146*bust, 0.090, 0.004),
 (1.355, 0.154*sh, 0.080, 0.010),
 (1.385, 0.140*sh, 0.070, 0.012),
 (1.410, 0.110*sh, 0.060, 0.012),
 (1.428, 0.080, 0.052, 0.011),
 (1.440, 0.060, 0.048, 0.010),
 (1.470, 0.045, 0.045, 0.006),
 (1.520, 0.042, 0.043, 0.000),
 (1.545, 0.040, 0.040, -0.004),
]
loft([(0,yo,z,rx,ry) for (z,rx,ry,yo) in T])
# bust (subtle, closed form like a mannequin)
for sx in (-1,1):
    ellipsoid((sx*0.058*bust, -0.040*bust, 1.255), (0.068*bust, 0.052*bust, 0.062*bust), (math.radians(8), 0, sx*0.3))
# legs (z, xoff, rx, ry, yoff)
L = [
 (0.945, 0.080, 0.050*thigh, 0.060*thigh, 0.014),
 (0.915, 0.086, 0.082*thigh, 0.090*thigh, 0.012),
 (0.860, 0.086, 0.084*thigh, 0.088*thigh, 0.008),
 (0.760, 0.083, 0.072*thigh, 0.076*thigh, 0.000),
 (0.640, 0.079, 0.060*thigh**0.7, 0.064*thigh**0.7, -0.004),
 (0.540, 0.076, 0.047*thigh**0.4, 0.050*thigh**0.4, -0.006),
 (0.480, 0.075, 0.045*thigh**0.4, 0.050*thigh**0.4, -0.002),
 (0.400, 0.074, 0.049*thigh**0.4, 0.056*thigh**0.4, 0.008),
 (0.310, 0.073, 0.044*thigh**0.3, 0.048*thigh**0.3, 0.008),
 (0.200, 0.072, 0.032, 0.034, 0.004),
 (0.110, 0.071, 0.023, 0.026, 0.004),
 (0.075, 0.071, 0.023, 0.028, 0.006),
]
for sx in (-1,1):
    loft([(sx*xo*(hip**0.6 if z>0.5 else hip**0.35), yo, z, rx, ry) for (z,xo,rx,ry,yo) in L])
    # foot, pointed as if on a low heel
    ellipsoid((sx*0.073, -0.048, 0.034), (0.033, 0.105, 0.030), (math.radians(-8),0,sx*math.radians(-6)))
    ellipsoid((sx*0.071, 0.012, 0.050), (0.027, 0.035, 0.040))
# arms: path from shoulder to wrist, rings perpendicular-ish (arms nearly vertical)
A = [  # t along path, rx, ry
 (-0.050, 0.012, 0.014),
 (-0.040, 0.030*arm, 0.034*arm),
 (-0.022, 0.041*arm, 0.046*arm),
 (0.00, 0.046*arm, 0.050*arm),
 (0.06, 0.045*arm, 0.049*arm),
 (0.14, 0.042*arm, 0.045*arm),
 (0.30, 0.040*arm, 0.042*arm),
 (0.50, 0.031*arm**0.6, 0.033*arm**0.6),
 (0.62, 0.032*arm**0.6, 0.036*arm**0.6),
 (0.85, 0.025, 0.029),
 (1.00, 0.020, 0.024),
]
for sx in (-1,1):
    s0 = Vector((sx*0.148*sh, 0.012, 1.352))
    s1 = Vector((sx*(0.205*sh+0.03*(hip-1)+0.012), 0.000, 0.835))
    rings = []
    for (t,rx,ry) in A:
        p = s0.lerp(s1, t)
        rings.append((p.x, p.y, p.z, rx, ry))
    loft(rings)
    # hand: slim, relaxed, palm facing the leg
    ellipsoid((s1.x+sx*0.003, -0.006, 0.780), (0.017, 0.042, 0.072), (math.radians(6), sx*math.radians(-5), 0))
    ellipsoid((s1.x-sx*0.010, -0.030, 0.800), (0.011, 0.012, 0.030), (math.radians(20), 0, 0))
# head: abstract egg, slightly forward, chin taper
ellipsoid((0, -0.010, 1.628), (0.072, 0.086, 0.104), (math.radians(-10),0,0))
ellipsoid((0, -0.040, 1.572), (0.046, 0.048, 0.050), (math.radians(-20),0,0))

me = bpy.data.meshes.new('Mannequin'); bm_all.to_mesh(me); bm_all.free()
obj = bpy.data.objects.new('Mannequin', me); scene.collection.objects.link(obj)
bpy.context.view_layer.objects.active = obj; obj.select_set(True)
rm = obj.modifiers.new('remesh','REMESH'); rm.mode='VOXEL'; rm.voxel_size=0.0035; rm.adaptivity=0
bpy.ops.object.modifier_apply(modifier='remesh')
sm = obj.modifiers.new('smooth','LAPLACIANSMOOTH'); sm.lambda_factor = 1.2; sm.iterations = 10; sm.use_volume_preserve = True
bpy.ops.object.modifier_apply(modifier='smooth')
cs = obj.modifiers.new('cs','CORRECTIVE_SMOOTH'); cs.iterations = 10; cs.factor=0.5
bpy.ops.object.modifier_apply(modifier='cs')
bpy.ops.object.shade_smooth()
obj.location.z += 0.024

def principled(name, color, rough, metal=0.0, coat=0.0, sss=0.0):
    mat = bpy.data.materials.new(name); mat.use_nodes = True
    b = mat.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if coat:
        b.inputs['Coat Weight'].default_value = coat
        b.inputs['Coat Roughness'].default_value = 0.05
    return mat
pc = P.get('plastic', (0.70, 0.68, 0.65))
obj.data.materials.append(principled('plastic', pc, 0.38, coat=0.8))
brass = principled('brass', (0.80, 0.60, 0.33), 0.22, metal=1.0)
bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=0.20, depth=0.018, location=(0, 0.01, 0.009))
b = bpy.context.active_object; b.data.materials.append(brass); bpy.ops.object.shade_smooth()
bev = b.modifiers.new('bev','BEVEL'); bev.width=0.006; bev.segments=4
bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.008, depth=0.30, location=(0.071, 0.012, 0.16))
r = bpy.context.active_object; r.data.materials.append(brass); bpy.ops.object.shade_smooth()

# studio cyclorama: floor curving into back wall
bpy.ops.mesh.primitive_plane_add(size=1)
cyc = bpy.context.active_object
cm = bmesh.new()
W=8; verts=[]
prof=[]
for i in range(30):  # floor from front to curve
    prof.append((-6+ i*(8/29), 0.0))
R=1.2
for i in range(1,25):
    a = math.radians(90*i/24)
    prof.append((2.0+R*math.sin(a), R-R*math.cos(a)))
for i in range(1,10):
    prof.append((3.2, R+i*0.5))
cm_verts=[]
for (yy,zz) in prof:
    cm_verts.append((cm.verts.new((-W,yy,zz)), cm.verts.new((W,yy,zz))))
for i in range(len(cm_verts)-1):
    a,b2 = cm_verts[i]; c,d = cm_verts[i+1]
    cm.faces.new((a,b2,d,c))
cm.to_mesh(cyc.data); cm.free()
bpy.ops.object.shade_smooth()
bgc = P.get('bg', (0.40, 0.36, 0.35))
cyc.data.materials.append(principled('bg', bgc, 0.85))
if view == 'back':
    cyc.rotation_euler.z = math.pi

def area(name, loc, target, energy, size, color=(1,0.96,0.90)):
    l = bpy.data.lights.new(name,'AREA'); l.energy=energy; l.size=size; l.color=color
    o = bpy.data.objects.new(name,l); scene.collection.objects.link(o); o.location=loc
    d = Vector(target)-Vector(loc); o.rotation_euler = d.to_track_quat('-Z','Y').to_euler()
f = 1 if view=='front' else -1
area('key', (-1.8, -2.4*f, 2.6), (0,0,1.1), 420, 2.0)
area('fill', (2.2, -2.0*f, 1.2), (0,0,1.0), 70, 3.0, (0.94,0.95,1.0))
area('rimL', (-1.2, 1.6*f, 2.0), (0,0,1.2), 380, 0.6)
area('rimR', (1.3, 1.6*f, 1.6), (0,0,1.0), 300, 0.6)
area('top', (0, 0, 3.4), (0,0,1.0), 60, 1.5)
world = bpy.data.worlds.new('w'); scene.world = world
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.12

cam_d = bpy.data.cameras.new('cam'); cam_d.lens = 85; cam_d.sensor_fit='VERTICAL'; cam_d.sensor_height=24
cam = bpy.data.objects.new('cam', cam_d); scene.collection.objects.link(cam); scene.camera = cam
dist = P.get('dist', 7.0); cz = 0.90
cam.location = (0, -dist*f, cz+0.05)
d = Vector((0,0,cz)) - cam.location
cam.rotation_euler = d.to_track_quat('-Z','Y').to_euler()

scene.render.engine='CYCLES'; scene.cycles.device='CPU'
scene.cycles.samples = P.get('samples',96); scene.cycles.use_denoising=True
scene.render.resolution_x = P.get('rx',768); scene.render.resolution_y = P.get('ry',1152)
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.render.image_settings.file_format='PNG'; scene.render.filepath=OUT
bpy.ops.render.render(write_still=True)
print('ok', OUT)
