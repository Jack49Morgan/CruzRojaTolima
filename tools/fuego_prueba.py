"""Data to test the fire spread model of the page (fuego-modelo.js). Run by hand; then: node tools/fuego_prueba.mjs DIR

    python3 tools/fuego_prueba.py incendios  DIR   # real fires of 🎬 Simulación: arrival times, wind, weather, relief, land cover
    python3 tools/fuego_prueba.py referencia DIR   # the same formulas computed by Pyretechnics (pip install pyretechnics)

Relief: Copernicus GLO-30. Land cover: ESA WorldCover 2021. Fires: data/simulacion/<event> (VIIRS detections, WindNinja, ERA5-Land).
Needs numpy, rasterio and Pillow. DIR gets the files; nothing is written in the repository.
"""
import sys, os, json, math, random

DIR = sys.argv[2] if len(sys.argv) > 2 else ""


def incendios():
    import numpy as np, rasterio
    from PIL import Image
    from rasterio.vrt import WarpedVRT
    from rasterio.enums import Resampling
    from rasterio.transform import from_origin
    from concurrent.futures import ThreadPoolExecutor
    os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR")
    R=os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),"data/simulacion/")
    RES=40; MG=1600
    def leer(url,x0,y1,w,h,rs):
        with rasterio.open(url) as s, WarpedVRT(s,crs="EPSG:3857",transform=from_origin(x0,y1,RES,RES),width=w,height=h,resampling=rs,nodata=0) as v: return v.read(1)
    def uno(a):
        ev,f,D=a
        x0,y1=f['esq'][0]-MG,f['esq'][1]+MG; w=(f['w']*20+2*MG)//RES; h=(f['h']*20+2*MG)//RES
        lon=lambda x:x/20037508.342789244*180; lat=lambda y:math.degrees(2*math.atan(math.exp(y/6378137))-math.pi/2)
        W,E,N,S=lon(x0),lon(x0+w*RES),lat(y1),lat(y1-h*RES)
        dem=np.zeros((h,w),'f4'); wc=np.zeros((h,w),'u1')
        for la in range(math.floor(S),math.floor(N)+1):
            for lo in range(math.floor(W),math.floor(E)+1):
                n=f"Copernicus_DSM_COG_10_N{la:02d}_00_W{-lo:03d}_00_DEM"; q=leer(f"/vsicurl/https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/{n}/{n}.tif",x0,y1,w,h,Resampling.bilinear); dem=np.where(dem==0,q,dem)
        for la in range(math.floor(S/3)*3,math.floor(N/3)*3+1,3):
            for lo in range(math.floor(W/3)*3,math.floor(E/3)*3+1,3):
                t=f"N{la:02d}W{-lo:03d}"; q=leer(f"/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{t}_Map.tif",x0,y1,w,h,Resampling.mode); wc=np.where(wc==0,q,wc)
        at=np.array(Image.open(R+ev+"/llegada.webp").convert("RGB")).astype(int); ax,ay=f['at']; a=at[ay:ay+f['h'],ax:ax+f['w']]; a=a[...,0]*256+a[...,1]
        H2,W2=f['h']//2,f['w']//2; b=a[:H2*2,:W2*2].reshape(H2,2,W2,2).transpose(0,2,1,3).reshape(H2,W2,4); b=np.where((b>0).sum(2)>=2, np.where(b>0,b,10**6).min(2),0)
        ar=np.zeros((h,w),'i4'); m=MG//RES; ar[m:m+H2,m:m+W2]=b
        base=os.path.join(DIR,f"{ev}_{f['id']}"); dem.astype('f4').tofile(base+".z"); wc.tofile(base+".wc"); ar.astype('i4').tofile(base+".ar")
        ds=D['viento']; dom='zona' if x0>=ds['zona']['esq'][0] and x0+w*RES<=ds['zona']['esq'][0]+ds['zona']['w']*400 and y1<=ds['zona']['esq'][1] and y1-h*RES>=ds['zona']['esq'][1]-ds['zona']['h']*400 else 'tolima'
        v=ds[dom]; dias=[]
        for d in range(v['dias']):
            im=np.array(Image.open(f"{R}{ev}/viento-{dom}-{d}.webp").convert("RGB")); dias.append(im.reshape(-1,v['h'],v['w'],3)[...,:2])
        uv=((np.concatenate(dias).astype('f4')-128)*v['esc']); 
        i0=max(0,int((x0-v['esq'][0])/v['res'])-1); i1=min(v['w'],int((x0+w*RES-v['esq'][0])/v['res'])+2); j0=max(0,int((v['esq'][1]-y1)/v['res'])-1); j1=min(v['h'],int((v['esq'][1]-y1+h*RES)/v['res'])+2)
        # resample to the box grid w2 (cell-centred)
        nx,ny=30,30; X=((x0+(np.arange(nx)+.5)*w*RES/nx)-v['esq'][0])/v['res']-.5; Y=(v['esq'][1]-(y1-(np.arange(ny)+.5)*h*RES/ny))/v['res']-.5
        X=np.clip(X,0,v['w']-1.001);Y=np.clip(Y,0,v['h']-1.001); a0,b0=X.astype(int),Y.astype(int); fx,fy=X-a0,(Y-b0)[:,None]
        g=lambda T:(T[:,b0][:,:,a0]*(1-fx)+T[:,b0][:,:,a0+1]*fx)*(1-fy)+(T[:,b0+1][:,:,a0]*(1-fx)+T[:,b0+1][:,:,a0+1]*fx)*fy
        out=np.stack([g(uv[...,0]),g(uv[...,1])],1).astype('f4'); out.tofile(base+".uv")
        json.dump(dict(ev=ev,id=f['id'],lug=f['lug'],w=w,h=h,cada=v['cada'],nt=len(out),dom=dom,t0=D['t0'],lat=f['cen'][0],lon=f['cen'][1],ha=f['ha'],H=D['clima']['h'],viirs=[q[0] for q in D['viirs'] if W<q[2]<E and S<q[1]<N],k=math.cos(math.radians(f['cen'][0]))),open(base+".json","w"))
        return base,dom,w,h,{int(c):int((wc==c).sum()) for c in np.unique(wc)}
    J=[]
    for ev,n in (("natagaima-2024",2),("san-luis-2026",12)):
        D=json.load(open(R+ev+"/evento.json")); J+=[(ev,f,D) for f in D['fuegos'][:n]]
    with ThreadPoolExecutor(6) as ex:
        for r in ex.map(uno,J): print(*r)


def referencia():
    import pyretechnics.fuel_models as fm, pyretechnics.surface_fire as sf
    NUM=dict(GR1=101,GR2=102,GR4=104,GR7=107,GS1=121,GS2=122,SH2=142,SH5=145,SH7=147,TU1=161,TU5=165,TL2=182,TL6=186,TL9=189)
    random.seed(1); out=[]
    for c,n in NUM.items():
        for _ in range(25):
            m1=random.uniform(.02,.14); mh=random.uniform(.3,1.3); mw=random.uniform(.6,1.5); U=random.uniform(0,200); wd=random.uniform(0,360); sl=random.uniform(0,.8); asp=random.uniform(0,360)
            m=fm.moisturize(fm.get_fuel_model(n),(m1,m1+.015,m1+.03,0.0,mh,mw))
            a=sf.calc_surface_fire_behavior_no_wind_no_slope(m)
            # planar: their wind is given along the slope plane; use aligned wind/slope to compare magnitudes, and flat for wind only
            b=sf.calc_surface_fire_behavior_max(a,U,0.0,0.0,0.0,False)
            s=sf.calc_surface_fire_behavior_max(a,0.0,0.0,sl,180.0,False)
            out.append(dict(c=c,m1=m1,mh=mh,mw=mw,U=U,sl=sl,R0=a['base_spread_rate'] if isinstance(a,dict) else a.base_spread_rate, Rw=b['max_spread_rate'] if isinstance(b,dict) else b.max_spread_rate, Iw=b['max_fireline_intensity'] if isinstance(b,dict) else b.max_fireline_intensity, e=b['eccentricity'] if isinstance(b,dict) else b.eccentricity, Rs=s['max_spread_rate'] if isinstance(s,dict) else s.max_spread_rate))
    json.dump(out,open(os.path.join(DIR,'ref.json'),'w'))


if __name__ == "__main__":
    que = {"incendios": incendios, "referencia": referencia}.get(sys.argv[1] if len(sys.argv) > 1 else "")
    if not que or not DIR:
        sys.exit(__doc__)
    os.makedirs(DIR, exist_ok=True)
    que()
