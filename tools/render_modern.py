"""Generate the optional orthographic sprite pack with Blender 4.3.
From the repository root: blender -b -t 6 -P tools/render_modern.py
Pass -- followed by individual sprite names to rebuild a subset
('ground' renders the terrain tiles).

Besides the WebP sprites (public/modern) every model is exported as glTF
binary (public/models/<name>.glb) for a later real-time 3D renderer.
Characters contain their nine animation poses as objects f0..f8.
Environment: MODERN_RENDER=0 exports models without rendering,
MODERN_GLB=0 renders without exporting models.
"""
import bpy
import bmesh
import math
import os
import random as rng
import sys
from math import sin, cos, pi
from mathutils import Vector, Euler

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 18
scene.cycles.max_bounces = 3
scene.cycles.use_denoising = False
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'WEBP'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.image_settings.quality = 92
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.world = bpy.data.worlds.new('Baltic sky')
scene.world.color = (.63, .78, 1.05)
out = os.path.abspath('public/modern')
os.makedirs(out, exist_ok=True)
models_out = os.path.abspath('public/models')
os.makedirs(models_out, exist_ok=True)
RENDER = os.environ.get('MODERN_RENDER', '1') != '0'
GLB = os.environ.get('MODERN_GLB', '1') != '0'
wanted = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
bpy.ops.object.camera_add()
camera = scene.camera = bpy.context.object
camera.data.type = 'ORTHO'
direction = Vector((1, -1, math.sqrt(2/3))).normalized()
camera.rotation_euler = (-direction).to_track_quat('-Z', 'Y').to_euler()
for pos, power, color in [((-.3,-5,6),4.6,(1,.84,.62)), ((-3,4,3),1.6,(.83,.93,1))]:
    bpy.ops.object.light_add(type='SUN', location=pos)
    lamp = bpy.context.object
    lamp.data.energy = power
    lamp.data.color = color
    lamp.data.angle = .19
    lamp.rotation_euler = (-Vector(pos)).to_track_quat('-Z','Y').to_euler()

mats = {}
def material(code):
    if code not in mats:
        m = bpy.data.materials.new(code)
        c = [int(code[i:i+2],16)/255 for i in (0,2,4)]
        m.diffuse_color = [((a+.055)/1.055)**2.4 for a in c] + [1]
        m.roughness = .78
        mats[code] = m
    return mats[code]

verts, faces, colors = [], [], []
def mesh(points, polys, col):
    base = len(verts)
    verts.extend(points)
    for p in polys:
        faces.append(tuple(base+i for i in p))
        colors.append(col)

def box(x,y,z,dx,dy,dz,col,rot=(0,0,0)):
    q = Euler(rot).to_matrix()
    points = [q @ Vector((a*dx/2,b*dy/2,c*dz/2)) + Vector((x,y,z))
              for c in (-1,1) for a,b in [(-1,-1),(1,-1),(1,1),(-1,1)]]
    mesh(points,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],col)

def rod(a,b,r,col,end=None,n=9):
    a,b = Vector(a),Vector(b)
    q = (b-a).to_track_quat('Z','Y')
    points = [pos+q@Vector((size*cos(i*2*pi/n),size*sin(i*2*pi/n),0))
              for pos,size in [(a,r),(b,end if end is not None else r)] for i in range(n)]
    mesh(points,[tuple(reversed(range(n))),tuple(range(n,2*n))]+
         [(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)],col)

def ball(x,y,z,rx,ry,rz,col,jitter=.06,n=8):
    base = Vector((x,y,z))
    points = []
    for j in range(1,6):
        lat = j*pi/6
        for i in range(n):
            angle = 2*pi*(i+.48*(j%2))/n
            p = Vector((rx*cos(angle)*sin(lat), ry*sin(angle)*sin(lat), rz*cos(lat)))
            points.append(base + p*rng.uniform(1-jitter,1+jitter))
    polys = [tuple(range(n)),tuple(reversed(range(4*n,5*n)))]
    for j in range(4):
        for i in range(n):
            a,b = n*j+i,n*j+(i+1)%n
            polys.extend([(a,a+n,b),(b,a+n,b+n)] if j%2==0 else [(a,a+n,b+n),(a,b+n,b)])
    mesh(points,polys,col)

def build_object(name,bevel=.012):
    """Turns the collected faces into one object with a material per colour."""
    model = bpy.data.meshes.new(name)
    model.from_pydata(verts,[],faces)
    keys = list(dict.fromkeys(colors))
    for k in keys:
        model.materials.append(material(k))
    for p,k in zip(model.polygons,colors):
        p.material_index = keys.index(k)
    bm = bmesh.new()
    bm.from_mesh(model)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bm.to_mesh(model)
    bm.free()
    obj = bpy.data.objects.new(name,model)
    scene.collection.objects.link(obj)
    if bevel:
        edge = obj.modifiers.new('Sunlit edges','BEVEL')
        edge.width = bevel
        edge.segments = 2
        edge.limit_method = 'ANGLE'
    verts.clear()
    faces.clear()
    colors.clear()
    return obj

def remove_object(obj):
    model = obj.data
    bpy.data.objects.remove(obj,do_unlink=True)
    bpy.data.meshes.remove(model)

def export_glb(name,objs):
    """Writes the objects as one glTF binary; materials keep their hex names
    (ff00bc marks the player colour)."""
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(filepath=os.path.join(models_out,name+'.glb'), export_format='GLB',
        use_selection=True, export_apply=False, export_yup=True, export_texcoords=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_normals=True, export_cameras=False, export_lights=False, export_animations=False)

def save(name,w,h,foot,scale=90.5097,bevel=.012):
    obj = build_object(name,bevel)
    if GLB:
        export_glb(name,[obj])
    if RENDER:
        render_view(name,w,h,foot,scale)
    remove_object(obj)

def render_view(name,w,h,foot,scale=90.5097):
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    camera.data.ortho_scale = max(w,h)/scale
    camera.location = direction*16 + Vector((0,0,(foot-h/2)/scale/cos(pi/6)))
    scene.render.filepath = os.path.join(out,name+'.webp')
    bpy.ops.render.render(write_still=True)

wood, oak, trim, dark = '78422b','b07542','ffe3ad','412629'
wall, glass, tile, slate = 'f7d598','234357','c54120','335061'
brick, copper, gold = 'a5442c','378887','ffc044'
def bush(x,y,r,flowers=False):
    for _ in range(13):
        a = rng.random()*2*pi
        xx,yy = x+cos(a)*r*.58,y+sin(a)*r*.58
        z = rng.uniform(.4,.96)*r
        ball(xx,yy,z,r*.56,r*.56,r*.6,rng.choice(['699932','89b33c','3d782e','b3c643']),.18,6)
        if flowers:
            ball(xx,yy,z+r*.56,.028,.028,.032,rng.choice(['ff6344','ffbd2c','fff1cc']),0,5)

def base(n):
    w = n-.18
    box(0,0,.005,w,w,.07,'796957')
    for i in range(n*4):
        for j in range(n*4):
            step = w/(n*4)
            box(-w/2+(i+.5)*step,-w/2+(j+.5)*step,.042,step-.005,step-.005,.036,
                rng.choice(['c7a375','b69367','d5b684','ceb38d','b19a7b']))
    for i in range(n*3):
        a = rng.uniform(-w/2,w/2)
        box(a,w/2,.055,.16,.17,.1,'a19679')
    bush(-w/2+.1,-w/2+.08,.19,True)
    bush(w/2-.07,w/2-.06,.24)

def barrel(x,y,z=.06):
    rod((x,y,z),(x,y,z+.23),.098,oak,n=12)
    for h in (.045,.17):
        rod((x,y,z+h),(x,y,z+h+.027),.103,dark,n=12)

def fence(x,y,length):
    for i in range(2):
        box(x+length/2,y,.15+i*.104,length,.04,.05,oak)
    for i in range(4):
        box(x+i*length/3,y,.19,.055,.065,.37,wood)

def house(x,y,w,d,h,roof=tile,plaster=wall,door=True):
    # Long facade faces south. East gable faces the other visible side.
    front,side = y-d/2,x+w/2
    box(x,y,h/2+.05,w,d,h,plaster)
    box(x,y,.117,w+.04,d+.045,.14,'897865')
    for z in [.21,h+.03]:
        box(x,y,z,w+.055,d+.055,.057,wood)
    columns = max(3,round(w/.41))
    step = w/columns
    for i in range(columns+1):
        cx = x-w/2+step*i
        box(cx,front-.01,h/2+.06,.044,.055,h,wood)
        if i==columns:
            continue
        cx += step/2
        if i==columns//2 and door:
            box(cx,front-.04,.316,.25,.055,.51,dark)
            for k in range(4):
                box(cx+(k-1.5)*.05,front-.07,.297,.046,.026,.442,oak)
            box(cx,front-.09,.57,.32,.17,.049,wood)
            box(cx,front-.115,.079,.35,.21,.066,'cec0a3')
            ball(cx+.068,front-.097,.312,.019,.018,.019,gold)
        else:
            z = min(.48,h*.56)
            box(cx,front-.032,z,.206,.038,.29,trim)
            box(cx,front-.055,z,.167,.019,.241,glass)
            box(cx,front-.075,z,.018,.025,.253,trim)
            box(cx,front-.075,z+.03,.17,.023,.02,trim)
            box(cx,front-.082,z-.14,.232,.078,.036,oak)
            for a in [-1,1]:
                box(cx+.13*a,front-.048,z,.055,.034,.269,copper)
        if h>1.08:
            box(cx,front-.028,.78,step,.074,.061,wood)
            box(cx,front-.035,.964,.21,.029,.27,trim)
            box(cx,front-.06,.964,.165,.025,.22,glass)
            box(cx,front-.079,.964,.022,.021,.23,trim)
    for v in [-1,0,1]:
        box(side,y+v*d/2,h/2+.04,.052,.045,h,wood)
    for v in [-1,1]:
        rod((side+.018,y,.227),(side+.018,y+v*d/2,h+.03),.029,wood,n=6)
    rise = d*.55
    ridge = h+.05+rise
    mesh([(x+a*w/2, y+b, z) for a in [-1,1] for b,z in [(-d/2,h+.04),(d/2,h+.04),(0,ridge)]],
         [(0,1,2),(3,4,5),(0,3,4,1),(1,4,5,2),(2,5,3,0)],plaster)
    box(side+.014,y,ridge-rise*.5,.06,.05,rise,wood)
    for a in [-1,1]:
        rod((side+.018,y,h+.05),(side+.018,y+d*.245*a,h+.05+rise*.5),.022,wood,n=5)
    span = d/2+.106
    pitch = math.atan(1.1)
    rows = math.ceil(span*11)
    for sign in [-1,1]:
        for row in range(rows):
            f = (row+.5)/rows
            yy,zz = y+sign*span*f, ridge-1.1*span*f
            box(x,yy,zz,w+.205,span/rows*1.63,.068,roof,(-sign*pitch,0,0))
            if sign<0:
                for i in range(int(w*7)+2):
                    xx = x-w/2-.088+(i+.31*(row%2))*.14
                    box(xx,yy-.026,zz+.032,.016,.136,.013,roof, (pitch,0,0))
        rod((side+.107,y,ridge+.05),(side+.107,y+sign*span,ridge-span*1.1+.05),.038,trim,n=6)
    rod((x-w/2-.115,y,ridge+.04),(x+w/2+.115,y,ridge+.04),.048,roof,n=10)

def chimney(x,y,h):
    box(x,y,h*.5,.16,.17,h,brick)
    box(x,y,h,.21,.21,.085,'deb381')
    box(x,y,h+.05,.135,.14,.05,dark)

def spire(x,y,z,r,h):
    rod((x,y,z),(x,y,z+h),r,copper,.028,8)
    ball(x,y,z+h,.057,.057,.057,gold)
    rod((x,y,z+h),(x,y,z+h+.31),.019,dark)
    box(x+.124,y,z+h+.24,.25,.025,.143,'ff00bc')

def hall():
    base(3)
    house(-.12,.18,2.1,1.3,1.28)
    chimney(-.83,.28,2.32)
    x,y = .58,-.59
    box(x,y,.901,.65,.59,1.71,brick)
    for h in [.18,1,1.7]:
        box(x,y,h,.71,.65,.078,trim)
    for dx in [-.29,.29]:
        box(x+dx,y-.308,.89,.06,.062,1.65,trim)
    box(x,y-.31,.46,.39,.066,.78,dark)
    box(x,y-.36,.46,.31,.05,.694,oak)
    for i in range(3):
        box(x,y-.51+i*.063,.078+i*.043,.5,.18,.07,'d4c3a0')
    for j in range(2):
        a=pi*j/2
        v=Vector((sin(a),-cos(a),0))
        c=Vector((x,y,1.35))+v*.31
        rod(c,c+.052*v,.212,dark,n=16)
        rod(c+.052*v,c+.065*v,.171,trim,n=16)
        box(*(c+.068*v),.022,.022,.22,wood)
        box(*(c+.075*v),.16,.16,.025,wood)
    rod((x,y,1.73),(x,y,2.005),.611,slate,.34,4)
    for i in range(8):
        a=pi*i/4
        box(x+.231*cos(a),y+.231*sin(a),2.18,.065,.065,.39,trim)
    rod((x,y,2),(x,y,2.33),.16,wood)
    spire(x,y,2.34,.4,.52)
    fence(-1.28,-1.29,.9)
    barrel(-.86,-.76)
    barrel(-.59,-.84)
    bush(-.23,-1.2,.205,True)
    bush(1.22,-.8,.18,True)

if not wanted or 'hall' in wanted:
    rng.seed(123)
    hall()
    save('hall',448,420,310)

team = 'ff00bc'
def flag(x,y,z):
    rod((x,y,.06),(x,y,z),.023,wood)
    box(x+.155,y,z-.132,.31,.027,.212,team)
    ball(x,y,z,.041,.041,.041,gold)

def stack(x,y,rows=3):
    for j in range(rows):
        for i in range(rows-j):
            yy = y+(i+j*.5)*.136
            z = .14+j*.125
            rod((x,yy,z),(x+.76,yy,z),.075,wood)
            rod((x+.76,yy,z),(x+.77,yy,z),.063,'edc881')

def stall(x,y,cloth):
    for dx in [-.42,.42]:
        for dy in [-.235,.235]:
            box(x+dx,y+dy,.435,.047,.045,.78,wood)
    box(x,y,.192,.875,.53,.28,oak)
    for i in range(7):
        xx=x+(i-3)*.14
        col = cloth if i%2==0 else 'fff0cc'
        for a in [-1,1]:
            box(xx,y+a*.178,.81,.142,.434,.033,col,(-a*.55,0,0))
        box(xx,y-.365,.657,.14,.026,.11,col)
        for k in range(3):
            ball(xx,y-.175+.157*k,.366,.075,.075,.079,[gold,'c13320','83b329'][i%3])

def building(name):
    big = name in ('markt','brarupmarkt','kaserne','gestuet','manufaktur','fabrik','bahnhof')
    base(3 if big else 2)
    if name.startswith('home'):
        i = int(name[-1])
        house(0,.14,1.37,1,.785,[tile,'b67a31',slate][i],[wall,'ffeacf','f7aa6d'][i])
        chimney(-.42,.15,1.56)
        bush(.54,-.58,.184,True)
        fence(-.78,-.77,.51)
        barrel(-.56,-.52)
    elif name in ('holzfaeller','bauernhof','meierei','speicher'):
        farm = name=='bauernhof'
        house(-.06,.27,1.28,.81,1.16 if name=='speicher' else .68,
              {'holzfaeller':slate,'bauernhof':'d19032','meierei':copper,'speicher':tile}[name],
              'c38349' if name in ('holzfaeller','speicher') else wall)
        if name=='holzfaeller':
            stack(-.25,-.73)
            rod((-.56,-.48,.06),(-.56,-.48,.36),.18,wood)
            box(-.56,-.48,.375,.145,.05,.115,'a5abab')
            rod((-.56,-.48,.41),(-.77,-.48,.74),.03,oak)
        elif farm:
            for j in range(3):
                rod((.4,-.54,.06+.237*j),(.4,-.54,.29+.237*j),.229,'f2b633',.209,14)
            rod((.4,-.54,.77),(.4,-.54,1.059),.27,tile,.023,12)
            fence(-.8,-.81,.78)
            for x in [-.61,-.35]:
                ball(x,-.51,.205,.135,.161,.142,'e8ac36')
        else:
            for i in range(4):
                barrel(-.57+i*.27,-.55)
            if name=='meierei':
                for i in range(3):
                    rod((.5,-.62,.061+i*.111),(.5,-.62,.16+i*.111),.143,gold)
            else:
                box(.4,-.54,.268,.42,.361,.43,oak)
                box(.4,-.54,.569,.328,.307,.33,'daac6e')
    elif name in ('heringszaun','salzsiederei','hafen'):
        for i in range(11):
            box(0,-.8+i*.154,.094,1.86,.148,.065,oak if i%3 else '955633')
        for x in [-.78,.78]:
            for y in [-.74,.72]:
                rod((x,y,.02),(x,y,.33),.069,dark)
                rod((x,y,.26),(x,y,.31),.075,trim)
        house(-.208,.224,.98,.69,.65,slate if name=='heringszaun' else tile,'dfaf75')
        for x in [-.48,-.235,.05]:
            barrel(x,-.49,.128)
        if name=='salzsiederei':
            chimney(.4,.14,1.43)
        else:
            rod((.56,-.23,.1),(.56,-.23,1.38),.035,wood)
            mesh([(.54,-.25,1.26),(.54,-.25,.47),(.54,-.81,.47)],[(0,1,2)],trim)
            if name=='hafen':
                spire(.55,.54,1.36,.294,.36)
                rod((.55,.54,.11),(.55,.54,1.38),.24,trim,.18)
    elif name=='lehmgrube':
        for i in range(4):
            rod((0,0,.065+i*.02),(0,0,.084+i*.02),.81-i*.1,['dd9752','c57032','b9592d','823724'][i],n=12)
        for i in range(32):
            a = i*1.04
            r = rng.uniform(.26,.65)
            ball(r*cos(a),r*sin(a),.16,.116,.14,.124,rng.choice([brick,'d67e40','a45531']))
        for x in [-.62,.51]:
            box(x,.08,.54,.104,.125,1.01,wood)
        box(0,.08,1.069,1.6,.165,.112,oak)
        rod((0,.08,1.05),(0,.08,.51),.019,dark)
        barrel(0,.08,.376)
    elif name=='muehle':
        rod((0,0,.076),(0,0,1.86),.576,'fff0cd',.34,12)
        for i in range(12):
            a=pi*i/6
            box(.482*cos(a),.482*sin(a),.99,.062,.062,.45,wood)
        for z,r in [(.2,.616),(.75,.712),(1.205,.556),(1.756,.435)]:
            rod((0,0,z),(0,0,z+.065),r,wood,n=12)
        rod((0,0,1.82),(0,0,2.25),.525,slate,.112,12)
        rod((0,0,1.739),(.42,-.42,1.739),.073,oak)
        box(0,-.54,.34,.25,.079,.52,wood)
        barrel(.49,-.55)
        barrel(.68,-.35)
    elif name in ('raeucherei','zollhaus'):
        house(-.1,.132,1.15,.924,1.08,slate if name=='raeucherei' else tile,brick if name=='raeucherei' else wall)
        chimney(.26,.1,2.03)
        if name=='raeucherei':
            chimney(-.07,.1,1.91)
            stack(-.41,-.754,2)
            barrel(.62,-.52)
        else:
            flag(.68,-.67,1.56)
            fence(-.79,-.79,.66)
    elif name in ('markt','brarupmarkt'):
        stall(-.702,-.519,team if name=='markt' else tile)
        stall(.537,-.75,'278785')
        stall(.64,.519,'dd8f22')
        for i in range(4):
            barrel(-.92+i*.26,.08)
        if name=='brarupmarkt':
            box(-.65,.78,.85,.58,.58,1.64,wall)
            spire(-.65,.78,1.69,.55,.532)
        else:
            stall(-.62,.77,slate)
    elif name in ('kaserne','gestuet','manufaktur','fabrik','bahnhof'):
        house(0,.48,2.23,1.16,1.205,slate if name in ['kaserne','bahnhof'] else tile,brick if name!='gestuet' else wall)
        if name in ('fabrik','manufaktur'):
            for x in ([.6,.04,-.54] if name=='fabrik' else [.6]):
                chimney(x,.5,2.36)
            stack(-.99,-1)
            barrel(.63,-.875)
        elif name=='bahnhof':
            for i in range(12):
                box(-1.2+i*.215,-.85,.092,.098,.72,.066,wood)
            for y in [-.64,-1.05]:
                box(0,y,.148,2.69,.063,.071,slate)
        else:
            fence(-1.28,-1.15,1.19)
            if name=='kaserne':
                rod((.8,-.72,.05),(.8,-.72,1.54),.377,'ad9482',n=8)
                for i in range(8):
                    box(.8+.34*cos(i*pi/4),-.72+.34*sin(i*pi/4),1.58,.142,.146,.224,'c3ac94')
                flag(.8,-.72,2.25)
            else:
                fence(.25,-1.12,.976)
                barrel(.816,-.671)
    elif name in ('schanze','bunker'):
        for i in range(3):
            rod((0,0,.05+.34*i),(0,0,.34+.34*i),.88-i*.12,'84764d' if name=='schanze' else '748081',.78-i*.12,8)
        rod((0,0,.92),(0,0,1.01),.652,dark,n=8)
        rod((0,0,1),(0,0,1.14),.73,slate,n=8)
        for x in [-.24,.24]:
            rod((x,-.45,.95),(x,-.92,1.13),.081,'252d3b')
    else:
        for i in range(4):
            z = .122+i*.401
            rod((0,0,z),(0,0,z+.35),.52,glass,.648,8)
            rod((0,0,z+.34),(0,0,z+.414),.716,'dae6eb',n=8)
            rod((0,0,z+.265),(0,0,z+.319),.652,'67ffd0',n=8)
            if name=='vertikalfarm':
                for k in range(16):
                    ball(.607*cos(k*pi/8),.607*sin(k*pi/8),z+.21,.133,.132,.095,'68ba36')
        if name=='schildturm':
            ball(0,0,1.89,.38,.38,.4,'56dcff')
        if name=='gezeitenwerk':
            for a in range(3):
                rod((0,0,1.73),(.749*cos(a*pi*2/3),.749*sin(a*pi*2/3),1.84),.06,trim,.138)
    if name not in ('kaserne','zollhaus','brarupmarkt','markt'):
        flag(.78 if not big else 1.24,.19,1.05)
    if big:
        save(name,448,420,310)
    else:
        save(name,328,320,238)

names = """home0 home1 home2 bauernhof holzfaeller muehle heringszaun raeucherei
lehmgrube markt kaserne brarupmarkt manufaktur hafen schanze bahnhof fabrik bunker
vertikalfarm gezeitenwerk schildturm meierei gestuet salzsiederei zollhaus speicher""".split()
for i,name in enumerate(names):
    if not wanted or name in wanted:
        rng.seed(300+i)
        building(name)

species = ['buche','eiche','birke','kiefer','fichte','weide','obst','erle']
def tree(sp):
    woodtone = 'e9d8b8' if sp=='birke' else wood
    height = {'birke':1.71,'eiche':1.34,'weide':1.02,'obst':.93}.get(sp,1.42)
    radius = {'eiche':.641,'birke':.327,'obst':.427,'erle':.481}.get(sp,.524)
    rod((0,0,0),(.03,.04,height),.109 if sp=='eiche' else .067,woodtone,.027)
    if sp in ['kiefer','fichte']:
        for tier in range(5):
            n = 13-tier
            z = .45+.32*tier
            r = (.577 if sp=='fichte' else .513)-tier*.084
            rod((0,0,z),(0,0,z+.62),r,['1f5141','256151','307343','488544','6a9c49'][tier],.021,11)
            for i in range(n):
                a = 2*pi*(i+.33*tier)/n
                rod((cos(a)*r*.69,sin(a)*r*.69,z+rng.uniform(-.046,.1)),(0,0,z+.45),
                    r*.306,rng.choice(['2a664c','277350','3a8a53','499153','577e3a']),.012,7)
        return
    palette = {
        'buche':['629a2d','96bb39','599535','74ac37'],
        'eiche':['326b39','48842f','6da338','497e29'],
        'birke':['93b734','acc83b','77a942','baca57'],
        'weide':['53874b','61994c','a4b83a','71a45f'],
        'obst':['4d832e','62983a','769528','8fad42'],
        'erle':['2a7552','428846','5dab56','699b3a'],
    }[sp]
    for i in range(16):
        a = i*2.4
        reach = radius*math.sqrt(i/16)
        x,y = reach*cos(a),reach*sin(a)
        z = height+(.43-i*.048)* (1.45 if sp=='birke' else .95)
        rod((.02,0,.4*height),(x,y,z),.045,woodtone,.024,6)
        size=radius*rng.uniform(.39,.61)
        ball(x,y,z,size,size,size*1.03,rng.choice(palette),.16)
        for k in range(9):
            b = k*2.4
            xx,yy = x+size*.753*cos(b),y+size*.753*sin(b)
            zz=z+size*rng.uniform(-.5,.65)
            ball(xx,yy,zz,size*.51,size*.51,size*(1.72 if sp=='weide' else .46),rng.choice(palette),.19,6)
            if sp=='obst' and k%2==0:
                ball(xx,yy,zz+.05,.047,.048,.045,'df3414',n=5)
for i,sp in enumerate(species):
    if not wanted or sp in wanted:
        rng.seed(126+i)
        tree(sp)
        save(sp,192,248,213,bevel=0)

# Each character occupies nine 160 x 184 cells in a sheet. Move parallel to
# the sensor to preserve identical perspective from frame to frame.
def actor(kind,f):
    walk = 1<=f<=4
    phase = (f-1)*pi/2
    step = sin(phase) if walk else 0
    lift = cos(phase) if walk else 0
    work = f in (5,6,8)
    steel,leather,skin = '8499ae','44282a','f7ac69'
    worker = kind=='arbeiter'
    mounted = kind in ('spaeher','gutsreiter')
    shooter = kind in ('schuetze','fuesilier','musketier','infanterist','exosoldat')
    vehicle = kind in ('panzer','kanone','drohne')
    if vehicle:
        if kind=='drohne':
            ball(0,0,1.21,.372,.338,.24,steel)
            for a in range(4):
                x,y = .59*cos(a*pi/2),.59*sin(a*pi/2)
                rod((0,0,1.21),(x,y,1.23),.05,dark)
                rod((x,y,1.23),(x,y,1.36),.08,team)
                box(x,y,1.39,.565,.064,.022,glass,(0,0,f*1.7))
            ball(.32,-.11,1.16,.116,.118,.098,team)
            return
        tank=kind=='panzer'
        for a in (-1,1):
            if tank:
                box(0,.42*a,.29,1.47,.31,.48,leather)
            for j in ([-.51,0,.51] if tank else [0]):
                rod((j,.31*a,.366),(j,.594*a,.366),.256 if tank else .38,slate if tank else oak,n=12)
                rod((j,.594*a,.366),(j,.629*a,.366),.128,dark)
        box(0,0,.583,1.37,.841,.38,'667748' if tank else wood)
        if tank:
            rod((0,0,.775),(0,0,1.082),.474,'486344',.38,8)
        box(0,-.441,.67,.53,.071,.172,team)
        rod((-.36,0,.906),(.96 if f==6 else 1.12,0,1.093),.137,steel if tank else dark,.078)
        return
    h = .83+.055*abs(lift)+(.038 if f==7 else 0)-(.102 if f==6 else 0)
    if mounted:
        h=1.293+abs(lift)*.095
        horse='75432d' if kind=='spaeher' else '3f3037'
        ball(0,0,h-.333,.728,.302,.325,horse)
        for i in [-1,1]:
            for j in [-1,1]:
                a = (.475*i,.181*j,h-.37)
                b = (.483*i+step*i*j*.195,.189*j,.091+max(lift*i*j,0)*.168)
                rod(a,b,.103,horse,.067)
                ball(*b,.096,.082,.077,dark)
        rod((.435,0,h-.278),(.698,0,h+.264),.218,horse,.163)
        rod((.692,0,h+.28),(1.024,0,h+.031),.151,horse,.116)
        rod((.815,0,h+.179),(.878,0,h+.135),.163,trim)
        rod((-.593,0,h-.245),(-.887,-.045,h-.88),.119,dark,.048)
        for j in [-1,1]:
            ball(.738,.135*j,h+.224,.034,.023,.032,'141919')
            rod((.641,.084*j,h+.321),(.582,.103*j,h+.505),.072,horse,.011)
        box(0,0,h-.138,.49,.665,.221,team)
    coat = team
    for side in (-1,1):
        hip = (0,side*.123,h)
        knee = (.074+side*step*.138,side*(.349 if mounted else .129),h-.344)
        foot = (-.082+side*step*.293,side*(.376 if mounted else .136),h-.667+max(0,side*lift)*.16)
        rod(hip,knee,.14,'344c5f',.108)
        rod(knee,foot,.11,leather,.088)
        ball(foot[0]+.058,foot[1],foot[2]-.023,.157,.109,.094,leather)
    lean = .16 if f==6 else .044
    rod((0,0,h-.084),(lean,0,h+.466),.221,coat,.262)
    rod((0,0,h+.013),(lean*.22,0,h+.111),.248,leather)
    box(.244,0,h+.056,.04,.14,.08,gold)
    ball(lean,0,h+.475,.256,.269,.085,trim if worker else steel)
    ball(lean+.036,0,h+.722,.235,.222,.266,skin)
    ball(lean-.058,0,h+.779,.225,.238,.256,leather)
    ball(lean+.235,0,h+.715,.071,.076,.073,skin)
    for side in [-1,1]:
        ball(lean+.213,side*.114,h+.772,.031,.023,.028,dark)
    if worker:
        rod((lean,0,h+.88),(lean,0,h+.929),.34,'d49334',n=14)
        rod((lean,0,h+.929),(lean,0,h+1.059),.224,'eeb554',.166)
    else:
        helmet = {'infanterist':'495738', 'schuetze':'688637', 'musketier':leather,
                  'fuesilier':'2e3549', 'knickwaechter':'836238', 'gutsreiter':gold}.get(kind,steel)
        radius = .394 if kind in ('musketier','knickwaechter') else .274
        rod((lean,0,h+.838),(lean,0,h+.902),radius,helmet,n=14)
        ball(lean,0,h+.905,.24,.247,.179,helmet)
        if kind=='fuesilier':
            rod((lean,0,h+.872),(lean,0,h+1.238),.23,helmet,.269,10)
            box(lean+.238,0,h+1.048,.038,.129,.124,gold)
        elif kind=='musketier':
            ball(lean-.163,-.14,h+1.101,.114,.066,.213,trim)
        elif kind=='exosoldat':
            ball(lean+.12,0,h+.779,.234,.259,.138,'49faff')
            for side in (-1,1):
                ball(lean,.284*side,h+.399,.23,.188,.181,steel)
            box(-.239,0,h+.299,.199,.48,.597,slate)
        elif kind=='infanterist':
            box(-.237,0,h+.256,.219,.424,.467,helmet)
        elif kind=='grabenspringer':
            box(lean-.128,-.323,h+.084,.418,.098,.568,copper)
        elif not shooter:
            ball(lean-.093,0,h+1.073,.176,.085,.09,team)
    for side in [-1,1]:
        shoulder = (lean,side*.234,h+.4)
        hand = (.232-side*step*.18,side*.302,h-.006)
        if side==-1:
            if worker or not shooter:
                hand = (.24,-.352,h+.199)
                if f==5: hand = (.179,-.337,h+.861)
                if f==8: hand = (.556,-.323,h+.597)
                if f==6: hand = (.603,-.281,h+.041)
            else: hand = (.434,-.309,h+(.469 if work else .21))
        elbow = ((hand[0]+lean)*.5-.076,side*.354,(hand[2]+h+.4)*.5-.136)
        rod(shoulder,elbow,.128,coat,.11)
        rod(elbow,hand,.106,trim if worker else steel,.076)
        ball(*hand,.092,.087,.094,skin)
        if side==1: continue
        if shooter:
            tip = (1.126,-.28,h+.451) if work else (.794,-.27,h+.916)
            rod((-.127,-.288,h+.116),hand,.089,wood)
            rod(hand,tip,.046,dark)
            if kind=='exosoldat':
                rod(hand,tip,.11,slate)
                ball(*tip,.097,.097,.11,'51fff6')
            if kind=='schuetze':
                rod((.605,-.689,h+.439),(.605,.185,h+.439),.034,oak)
        else:
            dx,dz = {5:(-.255,.463),8:(.357,.397),6:(.491,-.18)}.get(f,(.28,.6))
            tip = (hand[0]+dx,hand[1],hand[2]+dz)
            rod((hand[0]-dx*.454,hand[1],hand[2]-dz*.454),tip,.043,wood)
            if worker or kind=='knickwaechter':
                box(*tip,.303,.096,.214,steel,(0,math.atan2(dx,dz),0))
            else:
                rod(tip,(tip[0]+dx*.5,tip[1],tip[2]+dz*.5),.084,steel,.01,5)

actors = """arbeiter spaeher landsknecht schuetze knickwaechter gutsreiter grabenspringer
musketier fuesilier kanone infanterist panzer exosoldat drohne""".split()
for k,name in enumerate(actors):
    if wanted and name not in wanted:
        continue
    if GLB:
        poses = []
        for i in range(9):
            rng.seed(101+k)
            actor(name,i)
            poses.append(build_object(name+'_f'+str(i),0))
        export_glb(name,poses)
        for o in poses:
            remove_object(o)
    if not RENDER:
        continue
    for i in range(9):
        rng.seed(101+k)
        start = len(verts)
        actor(name,i)
        offset = camera.rotation_euler.to_quaternion() @ Vector(((i%3-1)*160/60,(1-i//3)*184/60,0))
        for j in range(start,len(verts)):
            verts[j]=Vector(verts[j])+offset
    sheet = build_object(name,0)  # Bilderbogen nur rendern; das Modell ist oben exportiert
    render_view(name,480,552,344,scale=60)
    remove_object(sheet)

# Replacements when an existing settlement reaches industry and the future.
def upgrade(name,age):
    big = name in ('hall','kaserne','markt')
    base(3 if big else 2)
    future = age==4
    skin = 'f7f6de' if future else brick
    band = '48e4ed' if future else trim
    def block(x,y,w,d,h):
        box(x,y,.06+h/2,w,d,h,skin)
        for i in range(round(h/.46)):
            z = .35+i*.46
            box(x,y,z,w+.022,d+.022,.218,glass)
            for k in range(1,6):
                box(x-w/2+w*k/6,y-d/2-.022,z,.038,.033,.24,skin)
            for k in range(1,4):
                box(x+w/2+.022,y-d/2+d*k/4,z,.03,.044,.24,skin)
            box(x,y,z-.12,w+.055,d+.055,.044,band)
        box(x,y,h+.088,w+.093,d+.093,.105,slate)
        box(x,y,h+.16,w+.05,d+.05,.049,band)
        box(x,y,h+.187,w*.875,d*.83,.05,glass if future else slate)
    if name=='hall':
        block(-.34,.14,1.58,1.67,1.42)
        block(.61,-.275,.83,.94,2.38 if future else 1.94)
        if future:
            ball(.61,-.275,2.56,.367,.367,.39,'63d9fa')
            rod((.61,-.275,2.56),(.61,-.275,3.3),.038,'8499ae')
        else:
            spire(.61,-.275,2.15,.42,.49)
        box(0,-.975,.149,1.43,.57,.157,trim)
        bush(-.943,-.942,.29,True)
    elif name=='speicher':
        for x,y in [(-.39,.38),(.39,.38),(-.39,-.347)]:
            h = 1.89 if future else 1.43
            rod((x,y,.06),(x,y,h),.342,skin,n=16)
            rod((x,y,h),(x,y,h+.284),.371,slate,.086,16)
            for z in [.21,h-.14,h*.57]:
                rod((x,y,z),(x,y,z+.077),.361,band,n=16)
        barrel(.32,-.34)
    elif name=='home':
        block(0,.27,1.356,.958,1.411 if future else .965)
        block(-.343,-.437,.733,.441,.503)
        bush(.445,-.482,.24,True)
    else:
        block(0,.59,2.34,1.15,.989)
        if name=='markt':
            stall(-.702,-.519,team)
            stall(.428,-.519,copper)
        else:
            block(-.787,-.448,.726,1.086,.979)
            for i in range(3):
                box(.447,-.35-.32*i,.116,1.31,.222,.08,slate)
                box(.447,-.35-.32*i,.16,.51,.027,.02,band)
    flag(1.13 if big else .64,-.773,1.47)
    dims = (448,420,310) if big else (328,320,238)
    save(name+str(age),*dims)

for age in (3,4):
    for i,name in enumerate(['hall','home','kaserne','markt','speicher']):
        if not wanted or name+str(age) in wanted:
            rng.seed(700+i)
            upgrade(name,age)

# ---------------------------------------------------------------- terrain tiles
# One tile is one world unit: the default scale (90.5097 px per unit) turns the
# square into the 128 x 64 diamond of the game. Everything inside a tile is
# periodic with period 1 and is laid out on a 3 x 3 patch, so blades and stones
# from neighbouring tiles overlap the edges exactly as they would on the map.
# The game clips the rendered rectangle to the diamond.
ground_out = os.path.join(out, 'ground')
os.makedirs(ground_out, exist_ok=True)
GROUND_KINDS = ['water', 'shallow', 'watt', 'sand', 'moor', 'clay', 'field', 'heath', 'grass']

def lattice(ix, iy, period, seed):
    h = (ix % period) * 374761393 + (iy % period) * 668265263 + seed * 2147483647
    h = (h ^ (h >> 13)) * 1274126177
    return ((h ^ (h >> 16)) & 0xffff) / 0xffff

def pnoise(u, v, period, seed):
    """Value noise with an integer period on the unit square (tileable)."""
    x, y = u * period, v * period
    ix, iy = math.floor(x), math.floor(y)
    fx, fy = x - ix, y - iy
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a, b = lattice(ix, iy, period, seed), lattice(ix + 1, iy, period, seed)
    c, d = lattice(ix, iy + 1, period, seed), lattice(ix + 1, iy + 1, period, seed)
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy

def pvoronoi(u, v, cells, seed):
    """Distance to the nearest and second nearest jittered cell point (tileable)."""
    x, y = u * cells, v * cells
    ix, iy = math.floor(x), math.floor(y)
    d1 = d2 = 9
    for oy in (-1, 0, 1):
        for ox in (-1, 0, 1):
            cx, cy = ix + ox, iy + oy
            px = cx + .15 + .7 * lattice(cx, cy, cells, seed)
            py = cy + .15 + .7 * lattice(cx, cy, cells, seed + 1)
            d = math.hypot(px - x, py - y)
            if d < d1:
                d1, d2 = d, d1
            elif d < d2:
                d2 = d
    return d1, d2

def pfbm(u, v, seed, base=2, octaves=3):
    s, amp, tot = 0, 1, 0
    for o in range(octaves):
        s += pnoise(u, v, base << o, seed + o * 17) * amp
        tot += amp
        amp *= .5
    return s / tot

def hexrgb(code):
    return [int(code[i:i+2], 16) / 255 for i in (0, 2, 4)]

def lerp3(a, b, t):
    return [a[i] + (b[i] - a[i]) * t for i in range(3)]

def ground_material(name, rough, transmission=0, ior=1.45, coat=0, spec=.5):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    attr = nt.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    nt.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['IOR'].default_value = ior
    bsdf.inputs['Transmission Weight'].default_value = transmission
    bsdf.inputs['Coat Weight'].default_value = coat
    bsdf.inputs['Specular IOR Level'].default_value = spec
    return m

def ground_plane(name, color, height, rough=.85, n=36, z=0, transmission=0, ior=1.45, coat=0, spec=.5):
    """3 x 3 tiles, vertex colours and heights from periodic functions of (u, v) in [0, 1)."""
    pts, polys, cols = [], [], []
    m = 3 * n
    for j in range(m + 1):
        for i in range(m + 1):
            x, y = -1.5 + i / n, -1.5 + j / n
            u, v = (x + .5) % 1, (y + .5) % 1
            pts.append((x, y, z + height(u, v)))
            cols.append(color(u, v))
    for j in range(m):
        for i in range(m):
            a = j * (m + 1) + i
            polys.append((a, a + 1, a + m + 2, a + m + 1))
    me = bpy.data.meshes.new(name)
    me.from_pydata(pts, [], polys)
    attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for k, c in enumerate(cols):
        lin = [((a + .055) / 1.055) ** 2.4 for a in c]
        attr.data[k].color = lin + [1]
    me.materials.append(ground_material(name, rough, transmission, ior, coat, spec))
    for p in me.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new(name, me)
    scene.collection.objects.link(obj)
    return obj

def scatter(count, fn, seed):
    """Calls fn(x, y, r) for random points of the unit tile and its 8 copies."""
    r = rng.Random(seed)
    for _ in range(count):
        x, y = r.random() - .5, r.random() - .5
        state = r.random()
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                rr = rng.Random(int(state * 1e9))
                fn(x + dx, y + dy, rr)

def blade(x, y, r, h, cols, lean=.35):
    a = r.random() * 2 * pi
    w = .006 + r.random() * .006
    tip = (x + cos(a) * h * lean * r.random(), y + sin(a) * h * lean * r.random(), h * (.6 + r.random() * .5))
    mesh([(x - w * sin(a), y + w * cos(a), 0), (x + w * sin(a), y - w * cos(a), 0), tip], [(0, 1, 2), (2, 1, 0)], r.choice(cols))

def pebble(x, y, r, size, cols):
    s = size * (.6 + r.random() * .8)
    ball(x, y, s * .25, s, s * (.7 + r.random() * .5), s * .45, r.choice(cols), .2, 6)

def ground_tile(kind, var):
    seed = 900 + GROUND_KINDS.index(kind) * 37 + var * 5
    objs = []
    def flat(name, c, h=lambda u, v: 0, **kw):
        objs.append(ground_plane(name, c, h, **kw))
    if kind == 'grass':
        lo, hi = hexrgb('5c9440'), hexrgb('a3c45a')
        flat('g', lambda u, v: lerp3(lo, hi, pfbm(u, v, seed)), lambda u, v: pfbm(u, v, seed + 3, 4) * .02)
        scatter(760, lambda x, y, r: blade(x, y, r, .04 + r.random() * .05, ['5b9a3a', '74ad42', '93c04e', '4c8435', 'adc65a']), seed)
        if var in (1, 3):
            scatter(7, lambda x, y, r: pebble(x, y, r, .02, ['ffffff', 'ffe36b', 'f7f2e3']), seed + 1)
        scatter(2, lambda x, y, r: pebble(x, y, r, .025, ['9a9a8c', '8a8778']), seed + 2)
    elif kind == 'sand':
        lo, hi = hexrgb('c49a5c'), hexrgb('e4c88f')
        flat('s', lambda u, v: lerp3(lo, hi, .55 * pfbm(u, v, seed) + .45 * (.5 + .5 * sin(2 * pi * (3 * u + 2 * v + pfbm(u, v, seed + 5))))),
             lambda u, v: .012 * sin(2 * pi * (3 * u + 2 * v + pfbm(u, v, seed + 5))), rough=.95)
        scatter(9, lambda x, y, r: pebble(x, y, r, .018, ['efe6d8', 'c9b9a5', 'a39b8f', 'f3d8c6']), seed)
        if var == 2:
            scatter(4, lambda x, y, r: blade(x, y, r, .09, ['9aa860', 'b2b673']), seed + 1)
    elif kind in ('water', 'shallow'):
        if kind == 'shallow':
            lo, hi = hexrgb('c9a970'), hexrgb('e9d39b')
            flat('bed', lambda u, v: lerp3(lo, hi, pfbm(u, v, seed)), lambda u, v: .01 * pfbm(u, v, seed + 2, 4), z=-.05)
            scatter(6, lambda x, y, r: pebble(x, y, r, .02, ['a39b8f', '7f8a6a']), seed)
            deep, light = hexrgb('3a9f98'), hexrgb('72c9b6')
            flat('w', lambda u, v: lerp3(deep, light, pfbm(u, v, seed + 7)),
                 lambda u, v: .0015 * sin(2 * pi * (2 * u + 3 * v)) + .002 * pnoise(u, v, 8, seed + 9),
                 rough=.3, transmission=.7, ior=1.33, spec=.05)
        else:
            deep, light = hexrgb('0b5571'), hexrgb('1d8199')
            flat('w', lambda u, v: lerp3(deep, light, pfbm(u, v, seed)),
                 lambda u, v: .002 * sin(2 * pi * (2 * u + 3 * v + pfbm(u, v, seed + 1))) + .002 * pnoise(u, v, 8, seed + 9),
                 rough=.35, spec=.06)
    elif kind == 'watt':
        lo, hi = hexrgb('6a604f'), hexrgb('8d8169')
        def wh(u, v):
            return .008 * sin(2 * pi * (4 * u + v + .6 * pfbm(u, v, seed + 2)))
        flat('m', lambda u, v: lerp3(lo, hi, pfbm(u, v, seed)), wh, rough=.5, spec=.12)
        pool = hexrgb('4f7d88')
        flat('p', lambda u, v: pool, lambda u, v: -.03 + .05 * pfbm(u, v, seed + 4, 2, 2), rough=.3, spec=.06)
        scatter(10, lambda x, y, r: pebble(x, y, r, .012, ['f2ece0', '5a4f45', 'd8cbb8']), seed)
    elif kind == 'moor':
        lo, hi = hexrgb('3f3a28'), hexrgb('6a6238')
        flat('m', lambda u, v: lerp3(lo, hi, pfbm(u, v, seed)), lambda u, v: .02 * pfbm(u, v, seed + 2, 4), rough=.7)
        pool = hexrgb('26302a')
        flat('p', lambda u, v: pool, lambda u, v: -.02 + .045 * pfbm(u, v, seed + 4, 2, 2), rough=.3, spec=.05)
        scatter(26, lambda x, y, r: [blade(x + r.uniform(-.03, .03), y + r.uniform(-.03, .03), r, .1, ['7c8a3a', '9a9548', '5f6d2e', 'c7b97a'], .2) for _ in range(6)], seed)
        if var % 2:
            scatter(5, lambda x, y, r: pebble(x, y + .0, r, .01, ['f5f2ea']), seed + 3)  # Wollgras
    elif kind == 'clay':
        lo, hi = hexrgb('8a6544'), hexrgb('b38a5f')
        def crack(u, v):
            d1, d2 = pvoronoi(u, v, 7, seed + 3)
            return min(1, (d2 - d1) * 14)
        flat('c', lambda u, v: [c * (.8 + .2 * crack(u, v)) for c in lerp3(lo, hi, pfbm(u, v, seed))],
             lambda u, v: .005 * crack(u, v) + .01 * pfbm(u, v, seed + 2), n=72, rough=.9)
        scatter(5, lambda x, y, r: pebble(x, y, r, .02, ['9a7a5a', '7e6450']), seed)
    elif kind == 'heath':
        lo, hi = hexrgb('5a4d36'), hexrgb('6f6445')
        flat('h', lambda u, v: lerp3(lo, hi, pfbm(u, v, seed)), lambda u, v: .015 * pfbm(u, v, seed + 2, 4))
        def shrub(x, y, r):
            for _ in range(5):
                xx, yy = x + r.uniform(-.04, .04), y + r.uniform(-.04, .04)
                s = r.uniform(.018, .034)
                ball(xx, yy, s * .8, s, s, s * .8, r.choice(['7d5670', '96648a', '6d5a40', '5f6e3f', '4f5f35', '7a6a42']), .25, 6)
        scatter(64, shrub, seed)
    elif kind == 'field':
        # Reihen parallel zur Kachel-x-Achse (Welt-x), 7 Reihen je Kachel
        rows = [(k + .5) / 7 - .5 for k in range(7)]
        if var == 2:  # gepflügt
            lo, hi = hexrgb('6e4f33'), hexrgb('9a7350')
            flat('f', lambda u, v: [c * (.75 + .25 * (.5 + .5 * sin(2 * pi * 7 * v))) for c in lerp3(lo, hi, pfbm(u, v, seed))],
                 lambda u, v: .018 * (.5 + .5 * sin(2 * pi * 7 * v)) + .006 * pnoise(u, v, 8, seed), n=56, rough=.95)
        else:
            soil = hexrgb('7a5a3c')
            flat('f', lambda u, v: [c * (.85 + .15 * pfbm(u, v, seed)) for c in soil],
                 lambda u, v: .008 * (.5 + .5 * sin(2 * pi * 7 * v)), n=56)
            crop = {0: (['d8b452', 'c9a441', 'e6c867', 'b8923a'], .11), 1: (['7fae45', '91bd4f', '6c9c3c'], .06),
                    3: (['e8d43c', 'f3df4a', 'd9c232'], .09)}[var]
            r0 = rng.Random(seed)
            for y0 in rows:
                per = 40 if var == 0 else 26
                for k in range(per):
                    x0 = (k + r0.random() * .6) / per - .5
                    for dx in (-1, 0, 1):
                        for dy in (-1, 0, 1):
                            rr = rng.Random(hash((y0, k)) & 0xffffff)
                            x, y = x0 + dx, y0 + dy + rr.uniform(-.012, .012)
                            if var == 0:
                                for s in range(5):
                                    blade(x + rr.uniform(-.01, .01), y + rr.uniform(-.01, .01), rr, crop[1], crop[0], .12)
                            elif var == 1:
                                s = rr.uniform(.016, .024)
                                ball(x, y, s * .9, s, s, s * .9, rr.choice(crop[0]), .25, 6)
                            else:
                                blade(x, y, rr, crop[1] * .8, ['6f9a3c', '5f8a34'], .1)
                                s = rr.uniform(.014, .02)
                                ball(x, y, crop[1], s, s, s * .7, rr.choice(crop[0]), .3, 5)
    if verts:
        objs.append(build_object('detail', 0))
    scene.cycles.samples = 192
    render_view_to(os.path.join(ground_out, f'{kind}-{var}.webp'), 128, 64)
    scene.cycles.samples = 18
    for o in objs:
        remove_object(o)

def render_view_to(path, w, h):
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    camera.data.ortho_scale = max(w, h) / 90.5097
    camera.location = direction * 16
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)

# Wege: 16 Nachbarschaftsmasken wie roadMask() im Spiel (1 = +x, 2 = -x, 4 = +y, 8 = -y,
# in Kachelkoordinaten u = x + .5, v = .5 - y). Weiche Ränder über die Alpha-Farbe der Fläche.
ROAD_DIRS = [(1, 0), (-1, 0), (0, 1), (0, -1)]

def star_dist(mask, u, v):
    segs = [(.5 + dx * .62, .5 + dy * .62) for k, (dx, dy) in enumerate(ROAD_DIRS) if mask & (1 << k)]
    if not segs:
        return math.hypot(u - .5, v - .5) - .12
    best = 9
    for ex, ey in segs:
        bx, by = ex - .5, ey - .5
        t = max(0, min(1, ((u - .5) * bx + (v - .5) * by) / (bx * bx + by * by)))
        best = min(best, math.hypot(u - .5 - bx * t, v - .5 - by * t))
    return best

def sstep(a, b, x):
    t = max(0, min(1, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)

def road_tile(mask):
    n = 72
    pts, polys, cols = [], [], []
    lo, hi = hexrgb('7a5a36'), hexrgb('a88552')
    grass = hexrgb('6f9444')
    for j in range(n + 1):
        for i in range(n + 1):
            x, y = -.51 + 1.02 * i / n, -.51 + 1.02 * j / n
            u, v = x + .5, .5 - y
            d = star_dist(mask, u, v) + (pfbm(u % 1, v % 1, 77, 6) - .5) * .08
            alpha = 1 - sstep(.15, .3, d)
            rut = math.exp(-((d - .095) ** 2) / .0004)
            c = [k * (1 - rut * .22) for k in lerp3(lo, hi, pnoise(u % 1, v % 1, 20, 78))]
            if d < .035:
                c = lerp3(c, grass, .5 * sstep(.4, .7, pnoise(u % 1, v % 1, 18, 79)))
            pts.append((x, y, .003 - rut * .006 + (.004 if d < .035 else 0)))
            cols.append(c + [alpha])
    for j in range(n):
        for i in range(n):
            a = j * (n + 1) + i
            polys.append((a, a + 1, a + n + 2, a + n + 1))
    me = bpy.data.meshes.new('road')
    me.from_pydata(pts, [], polys)
    attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for k, c in enumerate(cols):
        attr.data[k].color = [((a + .055) / 1.055) ** 2.4 for a in c[:3]] + [c[3]]
    mat = ground_material('road', .95, spec=.3)
    nt = mat.node_tree
    nt.links.new(nt.nodes['Color Attribute'].outputs['Alpha'], nt.nodes['Principled BSDF'].inputs['Alpha'])
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new('road', me)
    scene.collection.objects.link(obj)
    r = rng.Random(500 + mask)
    for _ in range(40):
        x, y = r.uniform(-.42, .42), r.uniform(-.42, .42)
        if star_dist(mask, x + .5, .5 - y) < .13:
            pebble(x, y, r, .012, ['d5c9ad', 'bfb39a', 'a49a88'])
    objs = [obj]
    if verts:
        objs.append(build_object('pebbles', 0))
    scene.cycles.samples = 192
    render_view_to(os.path.join(ground_out, f'road-{mask}.webp'), 128, 64)
    scene.cycles.samples = 18
    for o in objs:
        remove_object(o)

if RENDER and (not wanted or 'roads' in wanted):
    for mask in range(16):
        road_tile(mask)

if RENDER and (not wanted or 'ground' in wanted or any(w.startswith('ground:') for w in wanted)):
    only = [w[7:] for w in wanted if w.startswith('ground:')]
    for kind in GROUND_KINDS:
        if only and kind not in only:
            continue
        for var in range(4):
            ground_tile(kind, var)
