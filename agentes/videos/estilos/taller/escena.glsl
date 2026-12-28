// Rodilla montada en un banco de taller, acabado de dibujo: dos tonos, sombra azul plana. Sale color + clave de borde.
precision highp float; precision highp int; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
uniform vec2 R; uniform float T; uniform sampler2D B;
#define PI 3.14159265
float h1(float n){return fract(sin(n*91.7)*43758.5);} float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y);}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
float caja(vec3 p,vec3 b,float r){vec3 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r;}
float cil(vec3 p,float r,float h,float e){vec2 d=abs(vec2(length(p.xz),p.y))-vec2(r,h)+e;return min(max(d.x,d.y),0.)+length(max(d,0.))-e;}
float cono(vec3 p,float y0,float y1,float r0,float r1){float u=clamp((p.y-y0)/(y1-y0),0.,1.);vec2 d=vec2(length(p.xz)-mix(r0,r1,u*u*(3.-2.*u)),max(y0-p.y,p.y-y1));return min(max(d.x,d.y),0.)+length(max(d,0.));}
float eli(vec3 p,vec3 r){float a=length(p/r),b=length(p/(r*r));return a*(a-1.)/b;}
uniform float JR,FLEX,JS,LIMA,ESC,BIS,PES,TW,REL,ARENA,VASO,CAL,CHK,CAJ;uniform vec3 JP,ROM,CAPS; // flexion, altura del frasco, aplaste, resaltado, desgaste
const vec3 P=vec3(0,2.5,0);
float femur(vec3 q){float d=cono(q,.35,2.05,.25,.235);d=smin(d,length(q-vec3(0,.32,0))-.36,.3);
  vec3 a=q;a.x=abs(a.x)-.31;d=smin(d,eli(a-vec3(0,-.02,-.03),vec3(.27,.38,.42)),.16);
  d=max(d,-(length((q-vec3(0,-.34,.1))*vec3(1,.7,.5))-.13));return d;}
float cinta(vec3 p,vec3 a,vec3 b,float w,float g){vec3 u=b-a;float l=length(u);u/=l;vec3 q=p-a;float h=clamp(dot(q,u),0.,l);q-=u*h;vec3 n=normalize(cross(vec3(1,0,0),u));vec2 d=abs(vec2(q.x,dot(q,n)))-vec2(w,g)+.03;return length(vec3(max(d,0.),dot(q,u)))+min(max(d.x,d.y),0.)-.03;}
vec3 tib(vec3 p){p-=P;p.yz=rot(FLEX)*p.yz;return p;}
float tibia(vec3 q){float d=cono(q,-2.05,-.7,.2,.26);d=smin(d,eli(q-vec3(0,-.66,0),vec3(.62,.2,.42)),.34);d=max(d,q.y+.56);
  d=smin(d,length(q-vec3(0,-.98,.24))-.12,.2);
  vec3 f=q-vec3(-.52,0,-.16);f.x+=.1*sin(q.y*1.4);d=min(d,smin(cono(f,-2.0,-.95,.085,.095),length(f-vec3(0,-.92,0))-.15,.12));return d;}
const float GI=1.02;vec3 gru(vec3 p){p.xz=vec2(p.x*cos(GI)-p.z*sin(GI),p.x*sin(GI)+p.z*cos(GI));return p;}
vec2 u2(vec2 a,vec2 b){return a.x<b.x?a:b;}
// materiales: 1 piso 2 pared 3 zocalo 4 azul 5 perno 6 hueso 7 corte 8 cartilago 9 frasco 10 tapa 11 madera 12 menisco 13 estante
#if ESN==1
#define RA .47
#else
#define RA .32
#endif
#if ESN==0
vec3 bisL(vec3 p){p-=vec3(-1.45,1.55+BIS,.75);float c=cos(-.85),s=sin(-.85);p.xz=vec2(p.x*c-p.z*s,p.x*s+p.z*c);return p;}
vec3 pesL(vec3 p){p-=vec3(0,4.60+PES,0);p.xz=rot(-.22)*p.xz;return p;}
#endif
#if ESN==1
// tres hebras trenzadas; ROM = cuanto se abrio cada una
vec2 cuerda(vec3 p){vec2 r=vec2(9.,30.);float ap=max(abs(p.y-2.45)-1.72,0.);for(int i=0;i<3;i++){float an=p.y*2.7+TW+float(i)*2.0944,ro=i==0?ROM.x:i==1?ROM.y:ROM.z;float g=ro*1.75,y=abs(p.y-2.55),fu=ro>.001?exp(-max(y-g,0.)*3.2)*.42*min(1.,ro*6.)*(1.-.6*ro):0.;
  float ra=.205*mix(1.,.72,ro);vec2 c=vec2(cos(an),sin(an))*(.225+fu);if(ro>.001)ra*=.10+.90*smoothstep(0.,.62,y-g);float d=length(p.xz-c)-ra;if(ro>.001)d=max(d,g-y);d=max(d,abs(p.y-2.45)-1.86);if(d*.72<r.x)r=vec2(d*.72,30.+float(i));}return r;}
#endif
#if ESN==2
vec3 capL(vec3 p,int i){vec3 o=i==0?vec3(1.38,.2+CAPS.x,.50):i==1?vec3(1.70,.2+CAPS.y,.62):vec3(1.60,.2+CAPS.z,.24);p-=o;p.xz=rot(i==0?.7:i==1?-.5:.15)*p.xz;float a=i==0?CAPS.x:i==1?CAPS.y:CAPS.z;p.xy=rot(a*1.4)*p.xy;return p;}
vec3 calL(vec3 p){p-=vec3(-1.95,CAL,-.35);p.xz=rot(.20)*p.xz;p.y-=.12;p.yz=rot(-.20)*p.yz;return p;}
#endif
vec2 escena(vec3 p){vec2 r=vec2(p.y,1.);
  r=u2(r,vec2(p.z+2.6,2.));
#if ESN!=2
  r=u2(r,vec2(caja(p-vec3(0,.16,-2.5),vec3(9,.3,.1),.03),3.));
#endif
#if ESN<2
  // banco (al lado de la pieza, detras desde la camara)
  vec3 w=gru(p),v=vec3(w.z,w.y,-w.x);
  float d=caja(v-vec3(0,.09,-1.05),vec3(.95,.09,.62),.04);d=min(d,caja(v-vec3(0,2.3,-1.15),vec3(.2,2.25,.17),.04));
  vec3 q=v;q.x=abs(q.x);vec3 e=q-vec3(.2,.15,-1.15);d=min(d,max(max(e.x*.86+e.y*.5-.55,abs(e.z)-.05),max(-e.y,-e.x)));
  d=min(d,caja(v-vec3(0,4.18,-.62),vec3(.15,.15,.55),.03));
  float an=max(abs(length(w.xz)-RA)-.075,abs(w.y-4.18)-.17);d=min(d,an-.01);r=u2(r,vec2(d,4.));
  vec3 b=v-vec3(0,.21,-1.05);b.x=abs(b.x)-.78;b.z=abs(b.z)-.44;d=cil(b,.085,.05,.015);d=min(d,cil(b,.13,.012,.005));
  b=v-vec3(0,4.18,0);b.x=abs(b.x)-RA-.11;d=min(d,cil(b.yxz,.075,.05,.015));r=u2(r,vec2(d,5.));
  // repisa al fondo
  d=caja(p-vec3(-1.75,3.75,-2.4),vec3(.95,.06,.24),.02);r=u2(r,vec2(d,11.));
  for(int i=0;i<4;i++){float x=-2.45+.42*float(i);d=caja(p-vec3(x,4.12,-2.42),vec3(.14+.03*h1(float(i)),.31+.08*h1(float(i)+3.),.14),.02);r=u2(r,vec2(d,20.+float(i)));}
#endif
#if ESN==0
  float k=length(w-P)-2.7;if(k<.4){vec3 f=w-P;float g=femur(f);r=u2(r,vec2(g,f.y>2.03?7.:6.));
    vec3 a=f;a.x=abs(a.x)-.29;float ca=smin(eli(a-vec3(0,-.02,-.03),vec3(.31,.43,.48)),eli(f-vec3(0,.06,.18),vec3(.36,.34,.31)),.1);ca=max(ca,f.y-.10-.55*f.z+.02*sin(f.z*9.));r=u2(r,vec2(ca,8.));
    vec3 t=tib(w);g=tibia(t);r=u2(r,vec2(g,t.y<-2.03?7.:6.));
    vec3 m=t;m.x=abs(m.x)-.30;float me=max(length(vec2(length(m.xz*vec2(1.15,.85))-.30,(m.y+.51)*1.35))-.075,-(m.y+.60));r=u2(r,vec2(me,12.));
    r=u2(r,vec2(eli(t-vec3(0,-.56,0),vec3(.60,.075,.42)),8.));
    vec3 z=f;z.yz=rot(FLEX*.55)*z.yz;vec3 rp=vec3(0,.06,.66);r=u2(r,vec2(eli(z-rp,vec3(.25,.29,.13)),6.));
    vec3 lo=rp+vec3(0,-.24,0);lo.yz=lo.yz*rot(FLEX*.55);vec3 hi=rp+vec3(0,.24,-.01);hi.yz=hi.yz*rot(FLEX*.55);vec3 tu=vec3(0,-1.02,.36);tu.yz=tu.yz*rot(FLEX);
    float te=min(cinta(f,lo,tu,.13,.035),cinta(f,hi,vec3(0,1.25,.27),.14,.035));r=u2(r,vec2(te,14.));}
  if(ESC<9.){vec3 q=p-vec3(-1.30,ESC,1.0);q.xz=rot(.12)*q.xz;float g=length(q-vec3(0,.6,0))-1.3;if(g>.3)r=u2(r,vec2(g,11.));else{g=caja(q-vec3(-.42,.2,0),vec3(.23,.2,.45),.02);g=min(g,caja(q-vec3(0,.4,0),vec3(.23,.4,.45),.02));g=min(g,caja(q-vec3(.42,.6,0),vec3(.23,.6,.45),.02));r=u2(r,vec2(g,11.));}}
  if(BIS<9.){vec3 q=bisL(p);float g=length(q)-1.9;if(g>.3)r=u2(r,vec2(g,15.));else{g=caja(q-vec3(0,.46,-.02),vec3(.34,.42,.035),.02);vec3 z=q;z.yz=rot(-FLEX)*z.yz;g=min(g,caja(z-vec3(0,-.46,-.02),vec3(.34,.42,.035),.02));
    float cy=length(q.yz)-.10;cy=max(cy,abs(q.x)-.36);cy=max(cy,-(abs(abs(q.x)-.12)-.008));g=min(g,cy);r=u2(r,vec2(g,15.));
    vec3 a=q-vec3(0,.46,.02);a.x=abs(a.x)-.2;a.y=abs(a.y)-.22;g=length(a*vec3(1,1,1.6))-.055;a=z-vec3(0,-.46,.02);a.x=abs(a.x)-.2;a.y=abs(a.y)-.22;g=min(g,length(a*vec3(1,1,1.6))-.055);r=u2(r,vec2(g*.7,5.));
    g=caja(q-vec3(0,.56,-.17),vec3(.42,.60,.11),.02);g=min(g,caja(q-vec3(0,-.25,-.50),vec3(.13,1.30,.12),.02));g=min(g,caja(q-vec3(0,.6,-.36),vec3(.13,.2,.14),.02));g=min(g,caja(q-vec3(0,-1.50,-.40),vec3(.5,.05,.34),.02));r=u2(r,vec2(g,11.));}}
  if(PES<9.){vec3 q=pesL(p);float g=length(q-vec3(0,.6,0))-1.2;if(g>.3)r=u2(r,vec2(g,16.));else{g=length(q-vec3(0,.52,0))-.60;g=smin(g,cil(q-vec3(0,.06,0),.38,.06,.03),.12);g=max(g,-q.y);vec3 h=q-vec3(0,1.13,0);h.y*=.92;g=smin(g,length(vec2(length(h.xy)-.29,h.z))-.085,.1);r=u2(r,vec2(g*.9,16.));}}
#endif
#if ESN==1
  {float g=length(p.xz)-.95;g=max(g,abs(p.y-2.45)-2.);if(g>.25)r=u2(r,vec2(g,30.));else r=u2(r,cuerda(p));
  float a2=max(abs(length(p.xz)-.47)-.075,abs(p.y-.66)-.17)-.01;a2=min(a2,cil(p-vec3(0,.3,0),.30,.22,.03));a2=min(a2,cil(p-vec3(0,.62,0),.45,.06,.01));a2=min(a2,cil(p-vec3(0,.06,0),.62,.06,.02));r=u2(r,vec2(a2,4.));
  if(REL<9.){vec3 q=p-vec3(-1.62,REL,.75);g=length(q-vec3(0,.85,0))-1.25;if(g>.3)r=u2(r,vec2(g,17.));else{float y=q.y-.86;g=max(length(q.xz)-(.075+.36*smoothstep(.0,.42,abs(y))),abs(y)-.70)*.6;r=u2(r,vec2(g,17.));
    g=min(cil(q-vec3(0,.09,0),.52,.08,.03),cil(q-vec3(0,1.63,0),.52,.08,.03));vec3 z=q-vec3(0,.86,0);float an=atan(z.z,z.x);an=mod(an+.3,2.0944)-1.0472;z.xz=length(z.xz)*vec2(cos(an),sin(an));g=min(g,cil(z-vec3(.45,0,0),.045,.72,.01));r=u2(r,vec2(g,11.));}}}
#endif
#if ESN==2
  float d;
  // frasco
  vec3 j=p-JP;float s=JS;j.y/=s;j.xz*=sqrt(s);j.xz=rot(JR)*j.xz;float bj=length(j-vec3(0,.85,0))-1.2;
  if(bj<.4){d=cil(j-vec3(0,.64,0),.5,.64,.09);r=u2(r,vec2(d*.8,9.));d=cil(j-vec3(0,1.49,0),.40,.17,.05);r=u2(r,vec2(d*.8,10.));}else r=u2(r,vec2(bj,9.));
  if(p.x>.6&&CAJ<-9.){vec3 q=p-vec3(1.56,0,.44);float g=cil(q-vec3(0,.03,0),.62,.03,.02);g=smin(g,length(vec2(length(q.xz)-.64,q.y-.10))-.035,.08);r=u2(r,vec2(g,18.));
    for(int i=0;i<3;i++){vec3 k=capL(p,i);k.x-=clamp(k.x,-.13,.13);r=u2(r,vec2(length(k)-.105,40.+float(i)));}
    if(VASO<9.){q=p-vec3(2.28,VASO,-.45);r=u2(r,vec2(cil(q-vec3(0,.72,0),.40+.05*(q.y-.7),.72,.03)*.9,19.));}}
  if(CAL<9.){vec3 q=calL(p);float g=caja(q-vec3(0,.86,0),vec3(.86,.86,.04),.015);g=min(g,caja(q-vec3(0,.05,-.02),vec3(.95,.06,.16),.02));r=u2(r,vec2(g,q.z>.035&&q.y>.12?24.:11.));vec3 h=q-vec3(0,1.72,0);h.x=abs(abs(h.x)-.4)-.2;g=length(vec2(length(h.yz)-.10,h.x))-.022;r=u2(r,vec2(g*.8,5.));}
  if(CAJ>-9.){vec3 q=p-vec3(CAJ,.62,-.55);q.xz=rot(.30)*q.xz;r=u2(r,vec2(caja(q,vec3(.80,.62,.6),.04),25.));}
#endif
  return r;}
vec3 nor(vec3 p){vec2 e=vec2(.0012,0);return normalize(vec3(escena(p+e.xyy).x-escena(p-e.xyy).x,escena(p+e.yxy).x-escena(p-e.yxy).x,escena(p+e.yyx).x-escena(p-e.yyx).x));}
uniform vec3 CO,CT; uniform float FOC;
vec3 S(float r,float g,float b){return vec3(r,g,b)/255.;}
void main(){vec2 u=(gl_FragCoord.xy*2.-R)/R.y;vec3 w=normalize(CT-CO),x=normalize(cross(w,vec3(0,1,0))),y=cross(x,w),rd=normalize(u.x*x+u.y*y+FOC*w);
  float t=1.;vec2 h;for(int i=0;i<170;i++){h=escena(CO+rd*t);if(h.x<.0006*t||t>22.)break;t+=h.x*.85;}
  vec3 p=CO+rd*t,n=nor(p),L=normalize(vec3(-.62,.95,.55));int m=int(h.y+.5);
  float dif=dot(n,L),sh=1.;if(dif>0.){float q=.02;for(int i=0;i<70;i++){float g=escena(p+n*.012+L*q).x;if(g<.0008){sh=0.;break;}q+=max(g*.9,.006);if(q>9.)break;}}
  float luz=step(.12,dif)*sh;vec3 c=vec3(.8),som=vec3(.70,.72,.90);float clave=h.y,bri=0.;vec3 hv=normalize(L-rd);float es=dot(n,hv);
#if ESN==2
  if(m==1){vec2 q=p.xz*rot(.12);float ta=floor(q.y/.95);float g=ns(vec2(q.x*1.1+ta*7.,q.y*17.));c=S(206.,150.,92.);c=mix(c,S(176.,118.,66.),smoothstep(.66,.72,g));c*=.96+.07*h1(ta);c=mix(c,S(112.,70.,38.),step(.488,abs(fract(q.y/.95)-.5)));if(luz<.5&&dif>.1)c=mix(S(47.,72.,186.),c*vec3(.35,.4,.9),.25);luz=1.;}
  else if(m==2){c=S(196.,224.,218.);vec2 f=abs(fract(p.xy/.62+vec2(.0,.13))-.5);c=mix(c,S(226.,240.,236.),step(.478,max(f.x,f.y)));c*=.975+.05*ns(p.xy*1.3);if(luz<.5&&dif>.1)c*=vec3(.80,.84,.95);luz=1.;}
  else
#endif
  if(m==1){c=S(228.,224.,214.);vec2 g=p.xz*rot(.35)/1.7;vec2 f=abs(fract(g)-.5);float li=step(.4955,max(f.x,f.y));c=mix(c,S(188.,184.,176.),li);c*=.975+.05*ns(p.xz*2.5);if(luz<.5&&dif>.1){c=S(47.,72.,186.)*(.97+.05*ns(p.xz*6.));}luz=1.;}
  else if(m==2){c=S(238.,227.,207.)*(.97+.05*ns(p.xy*1.7));if(luz<.5&&dif>.1)c*=vec3(.86,.86,.93);luz=1.;}
  else if(m==3)c=S(72.,150.,152.);
  else if(m==4){c=S(48.,124.,186.);c*=.97+.06*ns(p.xy*vec2(3,1.3));bri=step(.985,es)*.35;}
  else if(m==5){c=S(196.,202.,212.);bri=step(.95,es);}
#if ESN==0
  else if(m==6||m==7){vec3 wp=gru(p),f=wp-P,tt=tib(wp);if(abs(tibia(tt))<abs(femur(f)))f=tt;c=S(244.,226.,188.);float r=ns(vec2(atan(f.z,f.x)*5.,f.y*1.6));r=ns(vec2(atan(f.z,f.x)*9.+r*2.,f.y*2.2));c=mix(c,S(214.,186.,138.),smoothstep(.02,.0,abs(r-.62))*.8*smoothstep(.25,.6,abs(f.y)));
    if(m==7){c=S(222.,120.,96.);float q=length(f.xz);c=mix(S(244.,226.,188.),c,step(q,.17));}bri=step(.982,es)*.6;}
#endif
  else if(m==8){c=mix(S(206.,230.,234.),S(196.,238.,38.),LIMA);bri=step(.965,es)*.7;}
  else if(m==12){c=mix(S(232.,128.,112.),S(196.,238.,38.),0.);bri=step(.97,es)*.5;}
#if ESN==0
  else if(m==15){c=S(238.,184.,66.);bri=step(.975,es);}
  else if(m==16){vec3 q=pesL(p);c=S(66.,70.,86.);vec2 t2=vec2(q.x/.9+.5,.5-(q.y-.50)/.45);if(q.z>.2&&t2.x>0.&&t2.x<1.&&t2.y>0.&&t2.y<1.)c=mix(c,vec3(.98,.95,.86),texture(B,vec2(t2.x*1200.,1700.+t2.y*600.)/vec2(4096.,2950.)).r);bri=step(.982,es)*.6;}
  else if(m==14){c=S(236.,176.,160.);vec3 f=gru(p);c=mix(c,S(206.,132.,120.),step(.62,ns(vec2(f.x*26.,f.y*2.))));}
#endif
  else if(m==9){vec3 j=p-JP;j.y/=JS;j.xz=rot(JR)*j.xz;float a=atan(j.x,j.z)/(2.*PI)+.5,v=(j.y-.075)/1.13;c=vec3(.965,.965,.98);if(v>0.&&v<1.&&abs(n.y)<.5)c=texture(B,vec2(a,(1.-v)*1490./2950.)).rgb;float q=dot(normalize(vec3(j.x,0,j.z)),normalize(vec3(-.62,0,.78)));bri=0.;}
  else if(m==10){vec3 j=p-JP;j.xz=rot(JR)*j.xz;float a=atan(j.x,j.z)*30./(2.*PI);c=mix(S(250.,250.,252.),S(150.,152.,172.),step(.40,abs(fract(a)-.5))*step(abs(n.y),.4)*step(abs(j.y/JS-1.47),.115));bri=0.;}
  else if(m==11){c=S(196.,142.,84.);float g=ns(vec2(p.x*1.2,p.y*26.+p.z*14.));c=mix(c,S(150.,98.,52.),step(.72,g));}
  else if(m==17){float y=p.y-REL-.86;c=S(214.,234.,238.);if(y<-.68+.62*ARENA&&y<-.04)c=S(240.,190.,80.);if(y>.04&&y<.52-.50*ARENA)c=S(240.,190.,80.);bri=step(.95,es)*.8;}
  else if(m==18){c=S(246.,246.,242.);}
#if ESN==1
  else if(m>=30){int i=m-30;c=i==0?S(246.,214.,160.):i==1?S(238.,120.,96.):S(88.,178.,184.);float an=p.y*2.7+TW+float(i)*2.0944;vec2 q=p.xz-vec2(cos(an),sin(an))*.225;float a=atan(q.y,q.x)-p.y*4.;float g=abs(fract(a*14./(2.*PI))-.5);c=mix(c,c*vec3(.70,.66,.72),step(.40,g));c=mix(c,c*vec3(.86,.84,.88),step(.5,fract(a*14./(2.*PI)*.5))*.6);float ro=i==0?ROM.x:i==1?ROM.y:ROM.z;c=mix(c,vec3(dot(c,vec3(.33)))*vec3(1.02,1.,.96),.55*ro);bri=step(.988,es)*.3;}
#endif
#if ESN==2
  else if(m==19){float y=p.y-VASO;c=y>1.08?S(226.,242.,246.):S(132.,200.,238.);if(abs(y-1.08)<.018)c=S(250.,253.,255.);if(n.y>.8)c=S(238.,248.,250.);vec3 q=p-vec3(2.28,VASO,-.45);float a=dot(normalize(vec3(q.x,0,q.z)),normalize(vec3(-.55,0,.83)));bri=step(.93,a)*step(a,.975)*.75*step(n.y,.5);}
  else if(m>=40){vec3 k=capL(p,m-40);c=k.x>0.?S(252.,250.,244.):S(238.,226.,200.);if(abs(k.x)<.008)c*=.62;bri=step(.93,es)*.9;}
  else if(m==24){vec3 q=calL(p);vec2 t2=vec2(q.x/1.72+.5,1.-(q.y)/1.72);c=texture(B,(vec2(1400.,1700.)+clamp(t2,0.,1.)*1200.)/vec2(4096.,2950.)).rgb;vec2 g=(t2-vec2(.04,.235))/vec2(.92/6.,.735/5.);vec2 ce=floor(g),f=fract(g)-.5;float id=ce.y*6.+ce.x;
    if(ce.x>=0.&&ce.x<6.&&ce.y>=0.&&ce.y<5.&&id<CHK){vec2 a=vec2(-.28,.02),b=vec2(-.06,.26),e=vec2(.32,-.28);vec2 pa=f-a,ba=b-a;float d=length(pa-ba*clamp(dot(pa,ba)/dot(ba,ba),0.,1.));pa=f-b;ba=e-b;d=min(d,length(pa-ba*clamp(dot(pa,ba)/dot(ba,ba),0.,1.)));if(d<.085)c=S(110.,30.,200.);}}
  else if(m==25){vec3 q=p-vec3(CAJ,.62,-.55);q.xz=rot(.30)*q.xz;c=S(214.,164.,104.);c*=.97+.05*ns(q.xy*vec2(3,40.));if(abs(q.x)<.12&&(q.y>.60||q.y>.25))c=S(240.,214.,160.);}
#endif
  else if(m>=20&&m<24){vec3 K[4]=vec3[4](S(222.,92.,64.),S(240.,186.,70.),S(72.,150.,152.),S(236.,230.,216.));c=K[m-20];}
  c=mix(c*som,c,luz);c=mix(c,vec3(1),bri*luz);
  o0=vec4(c,1);if(m==1||m==2)n=vec3(0,1,0);o1=vec4(n*.5+.5,h.y+t*.0);o1.w=h.y*1000.+min(t,99.);}
