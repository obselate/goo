#include "goo.slang"

float phase(float t, float cycles)
{
    return t * cycles * (6.28318530718 / 36.0);
}

float2 rotate(float2 p, float a)
{
    return p * cos(a) + float2(-p.y, p.x) * sin(a);
}

float fuse(float a, float b, float width)
{
    float h = max(width - abs(a - b), 0.0);
    return min(a, b) - h * h * 0.25 / width;
}

float mascot(float3 p, float t)
{
    p.y += 0.1;
    float d = length(p) - 0.71;
    d = fuse(d, length(p - float3(-0.55, -0.48, 0)) - 0.21, 0.26);
    d = fuse(d, length(p - float3(0.21, -0.62, -0.03)) - 0.26, 0.3);
    d = fuse(d, length(p - float3(0.73, -0.31, 0)) - 0.18, 0.25);
    d = fuse(d, length(p - float3(0.66, 0.31, 0)) - 0.17, 0.24);
    d = fuse(d, length(p - float3(-0.74, 0.02, 0)) - 0.18, 0.23);
    d = fuse(d, length(p - float3(-0.52, 0.53, 0)) - 0.2, 0.24);
    float drip = 1.02 + 0.075 * sin(phase(t, 10));
    float stem = length(float3(p.x - 0.37, p.y - clamp(p.y, 0.45, drip), p.z)) - 0.084;
    d = fuse(d, stem, 0.29);
    d = fuse(d, length(p - float3(0.37, drip, 0)) - 0.107, 0.07);
    return fuse(d, length(p - float3(-0.11, 0.81, 0)) - 0.105, 0.19);
}

float falloff(float outer, float inner, float value)
{
    return 1.0 - smoothstep(inner, outer, value);
}

float3 enamel(float3 n, float3 base, float metal)
{
    float3 r = reflect(float3(0, 0, -1), n);
    float horizon = r.y + 0.15 * r.x + 0.16 * sin(4.0 * r.x + 2.0 * r.z);
    float sky = falloff(-0.02, -0.45, horizon);
    float rim = pow(1.0 - saturate(n.z), 3.0);
    float3 cool = float3(0.47, 0.66, 1.0);
    float3 warm = float3(1.0, 0.68, 0.43);
    float3 light = lerp(float3(0.57, 0.65, 0.8), float3(1, 1, 0.98), sky);
    float shade = 0.32 + 0.68 * saturate(n.z * 0.8 - n.y * 0.55 - n.x * 0.22);
    float mirror = 0.13 + 0.83 * sky + 0.54 * smoothstep(0.38, 0.86, horizon);
    float3 color = base * light * lerp(shade, mirror, metal);
    color += cool * (0.09 + 0.3 * metal) * exp(-18.0 * abs(horizon - 0.48));
    color += warm * metal * 0.53 * exp(-26.0 * abs(horizon - 0.58)) * saturate(r.x + 0.1);
    color += 0.72 * falloff(0.25, 0.08, abs(r.y + 0.68)) * falloff(0.78, 0.38, abs(r.x + 0.37));
    color += 0.9 * falloff(0.08, 0.025, abs(r.x - 0.87)) * falloff(0.55, 0.0, abs(r.y));
    color += pow(saturate(dot(r, normalize(float3(-0.65, -0.7, 0.6)))), 80.0);
    return lerp(color, lerp(cool, warm, n.x * 0.5 + 0.5), rim * 0.88);
}

float hash(float2 p)
{
    float3 q = frac(p.xyx * float3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return frac((q.x + q.y) * q.z);
}

static const float PI = 3.14159265;
static const float tau = 6.2831853;
float ink(float d) { return 1.0 - smoothstep(-0.003, 0.003, d); }
float rbox(float2 p, float2 b, float r) {
    float2 q = abs(p) - b + r;
    return length(max(q,0.0)) + min(max(q.x,q.y),0.0) - r;
}
float solid(float edge, float z, float width, float rounding) {
    float2 q = float2(edge,abs(z) - width);
    return length(max(q,0.0)) + min(max(q.x,q.y),0.0) - rounding;
}
float hexagon(float2 p,float size) {
    float2 a=abs(p);
    return max(a.x,0.5*a.x+0.8660254*a.y)-size;
}
float shape(float3 p, int id, float t) {
    if(id==0) return mascot(p,t);
    if(id==1) {
        float a = atan2(p.y,p.x);
        float2 s = float2(length(p.xy)-0.619,p.z+0.205*cos(3.0*a+2.1*t));
        s = rotate(s,1.5*a+1.2*t);
        float d = length(s*float2(1.0,0.78))-0.274-0.068*cos(6*a+2.4*t);
        return fuse(d,length(p+float3(0,0.13,0.12))-0.546,0.2)*0.62;
    }
    if(id==2) {
        float3 q=p;
        q.y+=0.085*sin(q.x*3.7+t*1.56)*cos(2.4*q.z-t*1.08);
        q.x*=0.89;
        float fold=dot(sqrt(q.xy*q.xy+0.012),float2(0.8));
        float radius=lerp(length(q.xy),fold,0.67);
        return (length(float2(radius,q.z*1.39))-0.892)*0.54;
    }

    if(id==3) return solid(hexagon(p.xy,0.659),p.z,0.122,0.164);
    if(id==4) return solid(rbox(p.xy,float2(0.879,0.71),0.012),p.z,0.069,0.021);
    float3 k=float3(abs(p.x),p.yz);
    float d=length(p*float3(0.90,1.09,1.22))-0.789;
    float antenna=length(float3(k.x-0.473+0.328*(p.y+0.94),p.y-clamp(p.y,-0.94,-0.58),p.z))-0.049;
    d=fuse(d,antenna,0.134);
    d=fuse(d,length(k-float3(0.473,-0.94,0))-0.104,0.067);
    d=fuse(d,length(k-float3(0.797,-0.114,0))-0.177,0.087);
    d=fuse(d,length(k-float3(0.421,0.59,0))-0.197,0.22);
    return d;
}


static float blend;
float weight(int i) {
    float previous = i < 4 ? gooParam(2)[i] : gooParam(3)[i - 4];
    return previous * (1.0 - blend) + (i == int(gooParam(0).x) ? blend : 0.0);
}
float surface(float3 p,float4 s) {
    float d=0;
    if(s.z==1) d=shape(p,int(s.y),s.x);
    else {
        for(int i=0;i<6;i++) {
            float w=weight(i);
            if(w>0) d+=w*shape(p,i,s.x);
        }
    }
    float ripple=sin(5*p.x+s.x*1.7)*cos(p.y*4.2-s.x)*cos(p.z*4+s.x);
    return d+(0.017+0.065*s.w)*ripple;
}
float3 normalAt(float3 p,float4 s) {
    float2 e = float2(0.003,-0.003);
    return normalize(e.xyy*surface(p+e.xyy,s)+e.yyx*surface(p+e.yyx,s)
        +e.yxy*surface(p+e.yxy,s)+e.xxx*surface(p+e.xxx,s));
}
float dots(float2 p,float strength) {
    float2 g=frac(rotate(p,0.52)*22.0)-0.5;
    return falloff(strength+0.07,strength-0.07,length(g));
}
float3 paint(float3 p,float3 n,int id,float t) {
    float3 black=float3(0.032,0.029,0.065);
    float3 white=float3(1,0.988,0.94);
    float3 body=enamel(n,float3(1.04,1.05,1.13),0.53);
    float3 eye=black;
    float key=dot(n,float3(-0.46,-0.70,0.54));
    float rim=1.0-saturate(n.z);
    float3 r=reflect(float3(0,0,-1),n);
    float2 q=rotate(p.xy+float2(0,0.101),0.18);
    float2 gaze=gooParam(1).xy*0.21;
    float2 e=float2(abs(q.x-gaze.x)-0.29,q.y-gaze.y);
    float blink=falloff(0.112,0.013,abs(fmod(t,5.0)-4.3));
    float edge=length(e*float2(1,1+6*blink))-0.181;
    if(id==2) {
        float2 face=p.xy;
        face.y+=0.085*sin(3.7*face.x+t*1.56)*cos(2.4*p.z-t*1.08);
        face+=float2(0.051*sin(1.7*t),-0.083)*p.z;
        float2 cell=float2(face.x+face.y,face.x-face.y)*2.47;
        float2 f=frac(cell);
        float tri=step(f.x+f.y,1.0);
        float seed=hash(floor(cell)+tri*5.31);
        float crease=min(min(f.x,1-f.x),min(f.y,1-f.y));
        crease=min(crease,0.707*abs(f.x+f.y-1.0));
        float3 deep=float3(0.017,0.123,0.349);
        float3 blue=float3(0.085,0.53,0.828);
        float3 ice=float3(0.36,0.986,1.0);
        float lit=0.21+key*0.62+0.29*(seed-0.5)+0.115*tri;
        body=lerp(deep,blue,saturate(lit*1.41));
        body=lerp(body,ice,saturate((lit-0.63)*1.98));
        body+=ice*(0.088*falloff(0.018,0.002,crease)+0.57*rim);
        float shine=abs(face.x-face.y-1.35*sin((t-8.9)*1.03));
        body+=ice*(0.19*exp(-10.0*shine)+0.275*exp(-106.0*shine));
        float2 d=rotate(p.xy+float2(0,0.015),0.113);
        float cycle=t*0.38;
        d-=float2(-0.031*cos(PI*cycle-0.52),0.059*sin(tau*cycle-0.37));
        edge=length(float2(abs(d.x)-0.31,d.y))-0.169;
        body*=0.47+0.53*smoothstep(0.0,0.094,edge);
        eye=float3(0.965,1,1);
    } else if(id==3) {

        float2 local=rotate(p.xy,0.19);
        float hue=saturate(0.46+0.45*local.y+0.27*local.x);
        float3 amber=lerp(float3(1.0,0.762,0.194),float3(0.86,0.117,0.035),hue);
        body=amber*(0.84+0.32*key+0.07*sin(r.y*9+t));
        body+=float3(1.0,0.48,0.10)*(0.42*rim+0.61*exp(-abs(hexagon(p.xy,0.735))*31.0));
        body+=pow(saturate(key),19)*0.91+0.38*smoothstep(0.77,0.993,abs(r.x));
        body+=float3(0.13,0.09,0.04)*falloff(-0.22,-0.30,p.x+p.y);
        float2 d=rotate(p.xy+float2(0,0.04),0.16);
        edge=length(float2(abs(d.x)-0.284,d.y))-0.172;
        eye=float3(0.132,0.036,0.018);
    } else if(id==4) {

        float2 area=float2(0.879,0.71);
        float2 g=p.xy+area;
        float3 grey=float3(0.765,0.765,0.765);
        float3 navy=float3(0.015,0.021,0.508);
        body=grey;
        float border=rbox(p.xy,area,0.0);
        if(border> -0.028) body=lerp(white,black,step(min(g.x,g.y),min(area.x-p.x,area.y-p.y)));
        if(g.y>0.043&&g.y<0.244&&border< -0.041) {
            body=lerp(navy,float3(0.01,0.25,0.71),0.45*g.x);
            float2 btn=float2(area.x-p.x-0.142,g.y-0.143);
            if(max(abs(btn.x),abs(btn.y))<0.078) {
                body=grey;
                if(max(abs(btn.x),abs(btn.y))>0.062) body=btn.x+btn.y<0?white:black;
                if(abs(abs(btn.x)-abs(btn.y))<0.014&&length(btn)<0.067)body=black;
            }
            if(abs(g.x-0.136)<0.069&&abs(g.y-0.143)<0.064) body=white;
            if(abs(g.x-0.142)<0.052&&abs(g.y-0.146)<0.046) body=float3(0.17,0.58,0.99);
        }
        float2 v=p.xy-float2(0,0.118);
        if(border< -0.042&&g.y>0.25)body-=0.39*ink(length(frac(v*9.0)-0.5)-0.066);
        float2 d=float2(abs(v.x)-0.291,v.y);
        float keycap=rbox(d,float2(0.226,0.244),0.0);
        if(keycap<0) {
            body=grey;
            if(keycap> -0.023)body=d.x*sign(v.x)+d.y<0.0?white:float3(0.25,0.25,0.25);
        }
        edge=length(d)-0.139;
        eye=navy;
    } else if(id==5) {
        float3 violet=float3(0.477,0.03,0.95);
        float3 cyan=float3(0.059,0.871,1.0);
        float3 coat=lerp(violet,float3(0.02,0.21,0.976),saturate(n.x+0.4));
        body=lerp(float3(0.117,0.008,0.254),coat,step(0.096,key));
        body+=cyan*0.65*step(0.756,key)+0.124*dots(p.xy,0.26);
        body=lerp(body,float3(0.992,0.303,0.81),step(0.50,rim));
        float lapel=abs(p.x)*0.466+p.y;
        if(lapel>0.545)body=float3(0.041,0.009,0.102);
        if(abs(lapel-0.589)<0.034)body=lerp(cyan,violet,step(0.0,p.x));
        if(p.y< -0.82)body=cyan+0.26*key;
        float visor=rbox(p.xy+float2(0,0.084),float2(0.718,0.383),0.332);
        body=lerp(body,black,ink(visor-0.065));
        body=lerp(body,cyan,ink(visor-0.019));
        float3 glass=float3(0.038,0.031,0.205)+float3(0.061,0.04,0.25)*sin(p.x*3+p.y*2.4+t*0.35);
        glass+=0.108*falloff(0.18,0.054,abs(p.x+0.55*p.y+0.31));
        body=lerp(body,glass,ink(visor));
        float2 h=rotate(p.xy+float2(0,0.09),0.074);
        float charge=blink;
        float2 eyePos=float2(abs(h.x)-0.29,h.y);
        float focus=length(eyePos*float2(1.12,0.84))-0.171;
        float squint=max(abs(eyePos.y+0.37*eyePos.x)-0.061,abs(eyePos.x)-0.176);
        edge=lerp(focus,squint,charge);
        body+=cyan*0.69*exp(-abs(edge)*19)*step(visor,0);
        eye=float3(0.35,1,1);
    } else if(id==1) {
        float3 bands=0.66+0.33*cos(float3(1.7,0.3,0.0)+r.y*8.0+r.x*3.0+t*0.7);
        body=enamel(n,bands*float3(1.41,1.04,1.76),1)+float3(0.136,0.04,0.25);
        body+=white*0.86*falloff(0.18,0.021,abs(r.y-0.37*sin(3*r.x+t)));
        eye=float3(0.058,0.03,0.19);
        edge=length(e*float2(1.2,0.83))-0.173;
    }
    return lerp(eye,body,smoothstep(-0.005,0.005,edge));
}
float3 accent(int id) {
    if(id==1) return float3(0.62,0.31,1);
    if(id==2) return float3(0.2,0.77,1);
    if(id==3) return float3(1,0.36,0.11);
    if(id==4) return float3(0.2,0.85,0.68);
    if(id==5) return float3(1,0.17,0.72);
    return float3(0.28,0.54,0.92);
}

float4 gooShader(float2 uv,float4 source,float4 backdrop) {
    blend=smoothstep(0.0,0.86,gooTime()-gooParam(0).y);
    float selected=gooParam(0).x;
    float4 s=float4(gooTime(),selected,weight(int(selected)),0);
    float4 mouse=gooParam(1);
    uv.x=lerp(mouse.w,1.0,uv.x);
    float2 pos=(uv-float2(0.743,0.485))*float2(mouse.z,1)*max(4.18,6.44/mouse.z);
    float t=s.x;
    float3 base=float3(0.0353,0.0431,0.0627);
    float3 hue=0;
    s.w=1;
    for(int i=0;i<6;i++) {
        float w=weight(i);
        hue+=w*accent(i);
        s.w-=w*w;
    }
    float3 bg=base+hue*0.24*exp(-0.72*dot(pos,pos));
    float2 cell=pos*9;
    float seed=hash(floor(cell));
    float2 spot=frac(cell)-0.18-0.64*float2(seed,frac(seed*49));
    bg+=0.62*pow(seed,6)*exp(-dot(spot,spot)*320);
    for(int i=0;i<4;i++) {
        float2 q=rotate(pos,0.32-0.23*i+0.12*sin(t*0.17+i));
        float2 span=float2(1.33+0.178*i,0.83+0.126*i);
        float angle=t*(0.22+0.064*i)+i*1.78;
        float2 delta=q-span*float2(cos(angle),sin(angle));
        float band=abs(length(q/span)-1.0);
        float3 color=accent(i==0?2:(i==1?3:(i==2?4:1)));
        color=lerp(color,hue,0.15);
        bg+=color*(0.32*exp(-band*268)+0.077*exp(-band*22));
        float d=length(delta);
        bg+=color*0.56*exp(-8*d);
        float radius=0.076+0.023*cos(i*7.59);
        if(d<radius){
            float2 a=delta/radius;
            bg=enamel(float3(a,sqrt(saturate(1-dot(a,a)))),color*1.37,0.27);
        }
    }
    bg=lerp(base,bg,smoothstep(0.36,0.64,uv.x)*smoothstep(0.0,0.23,min(uv.y,1-uv.y)));
    float2 h=rotate(pos-0.088*mouse.xy,0.135*sin(t*0.91));
    h.y+=0.105*cos(1.54*t);
    if(length(h)<1.33) {
        float3 p=float3(h,1.3);
        float d=1;
        for(int i=0;i<47;i++) {
            d=surface(p,s);
            if(d<0.002||p.z< -1.2)break;
            p.z-=0.83*d;
        }
        if(d<0.006&&p.z> -1.2){
            float3 n=normalAt(p,s);
            if(s.z==1) bg=paint(p,n,int(s.y),t);
            else {
                float coverage=0;
                bg=0;
                for(int j=0;j<6;j++) {
                    float w=weight(j);
                    coverage+=w*w;
                    if(w>0) bg+=w*w*paint(p,n,j,t);
                }
                bg/=coverage;
            }
        }
    }
    return float4(saturate(bg),1);
}
