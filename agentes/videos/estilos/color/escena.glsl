precision highp float; precision highp sampler3D;
uniform vec2 R; uniform float T; uniform float J; uniform vec2 JJ; uniform sampler3D N; uniform sampler2D B; out vec4 O; float SH=0.;
#define PI 3.14159265
float cl(float x){return clamp(x,0.,1.);} float ss(float a,float b,float x){return smoothstep(a,b,x);}
float ex(float x){return 1.-pow(1.-cl(x),3.);}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float h1(float n){return fract(sin(n*127.1)*43758.5453);} vec2 h2(vec2 p){return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return textureLod(N,(i+f+.5)/32.,0.).r;}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*n3(p);p=p*2.03+7.1;a*=.5;}return s;}
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
float smax(float a,float b,float k){return -smin(-a,-b,k);}
vec2 U(vec2 a,vec2 b){return a.x<b.x?a:b;}
float el(vec3 p,vec3 r){float k=length(p/r);return k*(k-1.)/max(length(p/(r*r)),1e-4);}
float cx(vec3 p,vec3 a,vec3 b,float r1,float r2){vec3 d=b-a;float h=cl(dot(p-a,d)/dot(d,d));return length(p-a-d*h)-mix(r1,r2,h);}
float sg(vec2 p,vec2 a,vec2 b){vec2 q=p-a,d=b-a;return length(q-d*cl(dot(q,d)/dot(d,d)));}
struct M{vec3 a;float r;vec3 s;float w;vec3 e;}; // color, rugosidad, luz interna, brillo, emision
#if S==2||S==3
vec3 env(vec3 d){vec3 c=mix(vec3(.10,.06,.16),vec3(.50,.44,.62),ss(-.4,1.,d.y));
#else
vec3 env(vec3 d){vec3 c=mix(vec3(.03,.05,.08),vec3(.22,.30,.38),ss(-.4,1.,d.y));
#endif
  c+=vec3(3.1,3.1,3.1)*ss(.55,.75,d.y)*ss(.75,.35,abs(d.x+.35))*ss(-.9,-.1,d.z+.6);
  c+=vec3(1.4,1.2,1.9)*ss(.70,.86,d.x)*ss(.8,.3,abs(d.y-.1)); c+=vec3(1.5,1.7,1.9)*ss(.74,.88,-d.x)*ss(.7,.3,abs(d.y)); return c;}

#if S==0 // ------------------ rodilla. MODO 0 pantalla partida, 1 dentro de la desgastada, 2 dentro de la sana, 3 sana en marcha, 4 escalon, 5 pausa en el escalon
float BAD,TH,TG,GLO,LIFT=0.,SQ=0.; vec2 UU,VV; vec3 PAT; const vec3 C=vec3(-.05,0,0);
#define PIE (MODO==4||MODO==5)
float bien(float t){return .15+.95*(.5-.5*cos(t*1.6));}
void poseK(float lado){
#if MODO==0
  BAD=lado; if(BAD<.5){TH=bien(T);GLO=0.;}else{float j=T-1.10;TH=j<0.?bien(T):bien(1.10)+.05*sin(j*2.4)+.028*sin(j*58.)*exp(-mod(j,.62)*6.);GLO=j<0.?.12:.45+.55*exp(-mod(j,.62)*3.);} TG=TH*.5;
#elif MODO==6 // gancho A: cruje tres veces al doblarse
  BAD=1.;float dc=T<.35?9.:T<1.05?T-.35:T<1.80?T-1.05:T-1.80;TH=.30+.27*(ss(.35,.44,T)+ss(1.05,1.14,T)+ss(1.80,1.89,T))+.04*sin(T*60.)*exp(-dc*8.);GLO=.22+.78*exp(-dc*2.6);TG=TH*.5;
#elif MODO==7 // gancho B: el peso cae sobre el cojin
  BAD=0.;TH=.20+.04*sin(T*1.5);GLO=0.;float ca=cl((T-.12)/.36),dd=T<.48?9.:T<1.35?T-.48:T<2.15?T-1.35:T-2.15;LIFT=.40*(1.-ca*ca)+(dd>8.?0.:.05*exp(-dd*5.)*abs(sin(dd*12.)));SQ=dd>8.?0.:exp(-dd*3.2);TG=TH*.5;
#elif MODO==1
  BAD=1.;TH=.62+.02*sin(T*52.)*exp(-mod(T,.8)*5.);GLO=.35+.4*exp(-mod(T,.8)*3.);TG=TH*.5;
#elif MODO==2
  BAD=0.;TH=.50+.32*sin(T*1.25-.6);GLO=0.;TG=TH*.5;
#elif MODO==3
  BAD=0.;TH=bien(T*1.25+.4);GLO=0.;TG=TH*.5;
#elif MODO==4
  BAD=.85;float a=mix(1.45,1.02,ss(.15,1.25,T)),j=T-1.25;TH=j<0.?a:a+.03*sin(j*55.)*exp(-j*5.)-.42*ss(1.0,2.2,j)+.05*ss(.0,.35,j)*ss(1.1,.6,j);GLO=.15+.85*ss(1.15,1.35,T)*(.55+.45*exp(-mod(max(j,0.),.7)*3.));TG=0.;
#else
  BAD=.85;TH=.96+.015*sin(T*1.4);GLO=mix(.7,.10,ss(.3,2.1,T))*(.75+.25*sin(T*5.));TG=0.;
#endif
  UU=vec2(-sin(TH),cos(TH));VV=vec2(cos(TH),sin(TH));PAT=vec3(mix(.52,.50,cl(TH)),mix(.24,-.06,cl(TH/1.4))+.5*LIFT,0.);}
vec3 aF(vec3 p){vec2 d=p.xy-C.xy-vec2(0,LIFT);return vec3(dot(d,VV),dot(d,UU),p.z);}
float cond(vec3 q){return el(vec3(q.xy,abs(q.z))-vec3(-.08,.02,.235),vec3(.37,.345,.195));}
float troc(vec3 q){return el(q-vec3(.12,.16,0),vec3(.25,.25,.33));}
float muesca(vec3 q){return el(q-vec3(-.24,-.22,0),vec3(.36,.28,.085));}
float piel(vec3 p){vec3 q=aF(p);float d=cx(q,vec3(-.02,.25,0),vec3(-.10,6.5,0),.57,1.25);
  float c=smin(cx(p,vec3(-.08,-.5,0),vec3(-.22,-1.6,0),.48,.52),cx(p,vec3(-.22,-1.6,0),vec3(-.03,PIE?-3.6:-5.2,0),.52,PIE?.30:.24),.30);
  if(PIE)c=smin(c,cx(p,vec3(-.28,-3.98,0),vec3(1.25,-4.12,0),.27,.17),.35);
  d=smin(d,c,.28);return smin(d,el(p-PAT,vec3(.24,.36,.36)),.25);}
vec2 map(vec3 p){
  vec3 q=aF(p);float kc=cond(q),kt=troc(q);float nj=length(p.xy);
  float d=min(cx(q,vec3(0,.42,0),vec3(.05,1.25,0),.29,.175),cx(q,vec3(.05,1.2,0),vec3(-.02,6.,0),.175,.20));
  d=smin(d,smin(kc,kt,.10),.18);float mu=muesca(q);d=smax(d,-mu,.07);
  vec3 t=p;t.y-=.088*BAD;float g=smax(el(t-vec3(-.03,-.66,0),vec3(.43,.27,.53)),t.y+.485,.06);
  g=smin(g,cx(t,vec3(-.02,-.78,0),vec3(.02,-1.5,0),.32,.165),.14);g=min(g,cx(t,vec3(.02,-1.5,0),vec3(-.02,PIE?-3.5:-6.,0),.165,.15));g=smin(g,el(t-vec3(.27,-1.0,0),vec3(.11,.17,.11)),.12);
  float fi=min(cx(t,vec3(-.20,-.92,.40),vec3(-.14,PIE?-3.55:-6.,.27),.082,.072),el(t-vec3(-.20,-.88,.40),vec3(.12,.13,.11)));g=min(g,fi);
  if(PIE){g=min(g,el(t-vec3(-.02,-3.58,0),vec3(.24,.17,.25)));float f=min(el(p-vec3(-.36,-3.98,0),vec3(.29,.20,.17)),el(p-vec3(.02,-3.76,0),vec3(.25,.15,.17)));vec3 s=vec3(p.xy,abs(p.z));
    f=min(f,min(cx(s,vec3(.22,-3.88,.06),vec3(.92,-4.10,.09),.075,.055),cx(s,vec3(.20,-3.90,.12),vec3(.84,-4.12,.21),.065,.05)));f=min(f,min(cx(s,vec3(1.0,-4.11,.09),vec3(1.28,-4.15,.10),.052,.04),cx(s,vec3(.92,-4.13,.22),vec3(1.12,-4.16,.23),.048,.04)));g=min(g,f);}
  if(BAD>.1&&nj<1.0){float o=.055*BAD*ss(.52,.80,n3(p*vec3(6.5,8.,6.5)+3.))*ss(.95,.45,nj)*ss(.16,.30,abs(length(p.xz*vec2(1.,.8))-.12));g-=o;d-=o*.8;}
  vec2 r=U(vec2(d,1.),vec2(g,1.));
  float P=el(p-PAT,vec3(.125,.24,.22));r=U(r,vec2(P,1.));
  // cartilago
  if(nj<1.1){float tk=mix(.068,.014,BAD);float z=BAD>.1?.03*BAD*ss(.35,.62,n3(q*vec3(7.,7.,5.)+9.)):0.;float cf=smin(kc,kt,.10)-tk+z;cf=smax(cf,dot(q.xy,vec2(-.36,.93))-.17,.05);cf=smax(cf,-mu+.02,.05);r=U(r,vec2(cf,2.));
    vec3 s=vec3(t.xy,abs(t.z));float m=el(s-vec3(-.04,-.468,.25),vec3(.39,mix(.088*(1.-.30*SQ),.030,BAD),.255*(1.+.06*SQ)));m=smax(m,-(kc-tk-mix(.012,.0,BAD)),.02);r=U(r,vec2(m*.8,2.));
    r=U(r,vec2(el(p-PAT+vec3(.10,.0,0),vec3(.07,.20,.18)),2.));}
  // tendones
  float te=cx(vec3(p.xy,p.z*.55),PAT+vec3(.02,-.18,0),vec3(.33,-1.02,0),.062,.058);vec3 a=vec3(q.xy,q.z*.55);vec3 pq=aF(PAT);te=min(te,cx(a,pq+vec3(.02,.17,0),vec3(.33,1.7,0),.068,.095));te=min(te,cx(a,vec3(.33,1.7,0),vec3(.10,6.,0),.095,.24));r=U(r,vec2(te*.8,3.));
#if MODO<2||MODO==6
  if(BAD>.5){float tj=MODO==0?T-1.10:MODO==6?(T<.35?-1.:T<1.05?T-.35:T<1.80?T-1.05:T-1.80):mod(T,.8)+.02;vec3 o=vec3(.24,-.36,.30);if(tj>0.&&length(p-o)<1.4)for(int i=0;i<9;i++){float f=float(i);float u=tj-.035*f;if(MODO==0&&u>.62)u=mod(u,.62);if(u<0.)continue;vec3 v=vec3(.9*h1(f)+.15,1.0*h1(f+4.)-.1,1.5*h1(f+9.)-.35);vec3 c=o+v*u*(MODO==1?.35:1.)-vec3(0,1.3*u*u*(MODO==1?.3:1.),0);r=U(r,vec2(length(p-c)-(.007+.013*h1(f+2.))*(1.-.6*cl(u/.62)),4.));}}
#endif
#if MODO==4||MODO==5
  {float s=1e3;for(int i=0;i<3;i++){float f=float(i)-1.;vec3 c=vec3(-1.05+2.9*f+4.,-4.30+1.55*f-3.,0.);vec3 b=abs(p-c)-vec3(4.,3.-.04,2.6);s=min(s,length(max(b,0.))+min(max(b.x,max(b.y,b.z)),0.)-.04);}r=U(r,vec2(s,6.));}
#endif
  r.x*=.86;return r;}
vec2 mapD(vec3 p){vec2 r=map(p);if(r.y<1.5)r.x+=.004*n3(p*vec3(26.,20.,26.))+.0035*BAD*n3(p*48.)*ss(1.1,.4,length(p.xy));else if(r.y>1.5&&r.y<2.5)r.x+=mix(.0,.016,BAD)*n3(p*17.);else if(r.y<3.5){vec3 q=aF(p);r.x+=.004*sin(q.z*95.+2.*n3(p*4.));}return r;}
M mat(vec3 p,float id){float nj=length(p.xy);vec3 gl=vec3(1.15,.12,.03)*GLO*BAD*exp(-nj*nj*3.4)*(MODO==1?.22:.55);
  if(id<1.5){float f=fbm(p*3.2);vec3 c=mix(vec3(.58,.47,.33),vec3(.80,.72,.59),f*1.25);c=mix(c,vec3(.44,.25,.14),.80*BAD*ss(1.2,.3,nj)*ss(.30,.62,fbm(p*5.+2.)));return M(c,.46,vec3(.9,.55,.32),.6,gl);}
  if(id<2.5){float f=n3(p*9.);return M(mix(mix(vec3(.20,.44,.60),vec3(.36,.62,.76),f),mix(vec3(.46,.33,.13),vec3(.62,.47,.22),f),BAD),mix(.12,.5,BAD),mix(vec3(.35,.75,1.),vec3(.8,.4,.1),BAD),mix(2.0,.4,BAD),mix(vec3(.02,.085,.13)+SQ*vec3(.04,.20,.32)*exp(-pow((p.y+.45)*4.,2.)),vec3(0),BAD)+gl*.8);}
  if(id<3.5)return M(mix(vec3(.80,.66,.62),vec3(.90,.80,.76),n3(p*vec3(5.,3.,30.))),.32,vec3(.9,.5,.45),.9,gl*.5);
  if(id<4.5)return M(vec3(.86,.72,.52),.6,vec3(.6,.4,.2),.4,vec3(.25,.12,.04));
  float v=fbm(vec3(p.x*1.2,p.y*1.2,p.z*7.)),b=ss(.05,.0,abs(fract(p.z*.55+.5)-.5)-.0);vec3 c=mix(vec3(.19,.10,.055),vec3(.42,.25,.14),v);return M(c*(1.-.4*b),.34,vec3(.4,.2,.1),.9,vec3(0));}
vec3 LD(){return normalize(vec3(.55,.75,.85));}
void cam(out vec3 ro,out vec3 ta,out float f,out float foc){f=1.9;
#if MODO==0
  float z=1.-.10*ex(T/2.6);ro=vec3(1.7,.35,6.5)*z;ta=vec3(.02,-.10,0);
#elif MODO==6
  float z=1.12-.17*(ss(.35,.50,T)+ss(1.05,1.20,T)+ss(1.80,1.95,T))-.02*T;ro=vec3(3.7,.55,4.3)*z;ta=vec3(.08,-.16,0);
#elif MODO==7
  float dd=T<.48?9.:T<1.35?T-.48:T<2.15?T-1.35:T-2.15;ro=vec3(1.75-.22*T,.12+.03*sin(dd*40.)*exp(-dd*9.),3.9-.40*T);ta=vec3(.03,-.22,0);
#elif MODO==1
  float k=ex(T/1.15);ro=mix(vec3(1.9,.5,5.6),vec3(.98-.10*T,-.02,1.62),k);ta=mix(vec3(0,-.1,0),vec3(.04,-.36,.12),k);
#elif MODO==2
  float a=.62-.16*T;ro=vec3(1.95*sin(a),-.02+.05*T,1.95*cos(a));ta=vec3(.03,-.33,.05);
#elif MODO==3
  ro=vec3(2.7-.22*T,.45,5.6-.10*T);ta=vec3(.0,-.05,0);f=1.75;
#elif MODO==4
  float k=ss(1.1,1.7,T);ro=mix(vec3(3.2,-.3,11.6),vec3(3.0,-.2,9.8),k);ta=mix(vec3(.55,-1.75,0),vec3(.40,-1.20,0),k);
#else
  ro=vec3(3.6-.16*T,-.35,6.6-.1*T);ta=vec3(.12,-.55,0);f=1.75;
#endif
  foc=length(ro-ta)-.25;}
vec3 fondo(vec3 d){float l=length(d.xy+vec2(0,.03));vec3 a=mix(vec3(.045,.17,.24),vec3(.006,.018,.034),ss(.0,.42,l)),b=mix(vec3(.20,.045,.030),vec3(.022,.008,.012),ss(.0,.42,l));return mix(a,b,PIE?.30+.5*GLO*BAD:BAD)*(PIE?1.7:1.);}
#endif

#if S==1 // ------------------ red de colageno del cartilago. MODO 0 sana, 1 se afina con los anos
void poseK(float l){}
float D(){return MODO==0?0.:ss(.35,3.0,T);}
vec3 fibr(vec3 p,int k,out float id,out float lx){float fk=float(k);float a=(k==1?-1.:1.)*(.50+.12*fk);vec2 c=p.xy;c.y+=D()*(.30*exp(-c.x*c.x/.35)+.10)*ss(-2.6,.9,c.y);vec2 q=rot(a)*c;float y=q.y+fk*.21+.035*sin(q.x*1.7+fk+T*.5)+D()*.17*sin(q.x*2.3+floor(q.y/.6)*2.1+fk*1.7+.4*sin(T*1.2));float G=.60;float i=floor(y/G+.5);id=h1(i*3.7+fk*17.3+2.);lx=q.x;return vec3(y-i*G,p.z+.10+.40*fk+.05*sin(q.x*2.+i),i);}
vec2 map(vec3 p){vec2 r=vec2(p.z+2.1,5.);if(p.z>.75){return vec2(p.z-.35,5.);}
  for(int k=0;k<3;k++){float id,lx;vec3 e=fibr(p,k,id,lx);float R1=(.115+.05*id)*(1.-.62*D());float l=length(e.xy)-R1;if(id<.66){float g=.70*ss(.15,1.,D());float u=abs(mod(lx-id*9.,3.3)-1.65);l=smax(l,(g>.01?g-u+.02*sin(e.x*60.):-1.),.10);}r=U(r,vec2(l*.66,10.));}
  {vec2 q=rot(-.95)*p.xy;q.y+=.12*D()*sin(q.x*3.);float G=.86;float i=floor(q.y/G+.5);float y=q.y-i*G;float am=.078*(1.-.75*D());float w=q.x*11.+i+T*.8;float l=length(vec2(y-am*sin(w),p.z-.02-am*cos(w)))-.027*(1.-.4*D());r=U(r,vec2(l*.55,11.));}
  {vec3 g=p-vec3(0,T*.10,0);vec3 i=floor(g/1.1),c=fract(g/1.1)-.5;float h=h1(dot(i,vec3(1.,7.3,3.1)));vec3 o=(vec3(h,h1(h*9.),h1(h*5.))-.5)*.55;float w=length(c*1.1-o)-(.045+.05*h)*(1.-.8*D());r=U(r,vec2(max(w,.0)>.25?.22:w*.8,12.));}
  return r;}
vec2 mapD(vec3 p){vec2 r=map(p);if(r.y>9.5&&r.y<10.5){float m=9.,tw=0.;for(int k=0;k<3;k++){float id,lx;vec3 e=fibr(p,k,id,lx);float l=length(e.xy);if(l<m){m=l;tw=sin(atan(e.y,e.x)*4.+lx*11.);}}r.x-=.0075*tw;}else if(r.y<6.)r.x+=.15*n3(p*1.3);return r;}
M mat(vec3 p,float id){float a=D();
  if(id<5.5){float f=fbm(p*1.1);return M(mix(mix(vec3(.02,.10,.17),vec3(.05,.24,.34),f),mix(vec3(.10,.05,.03),vec3(.22,.11,.06),f),a),.6,vec3(.2,.5,.7),.2,mix(vec3(.004,.02,.035),vec3(.012,.004,.002),a));}
  if(id<10.5){float f=n3(p*14.);return M(mix(mix(vec3(.46,.62,.74),vec3(.66,.79,.87),f),mix(vec3(.50,.34,.19),vec3(.66,.48,.30),f),a),mix(.20,.48,a),mix(vec3(.35,.72,1.),vec3(.9,.45,.2),a),mix(1.25,.45,a),mix(vec3(.02,.065,.095),vec3(.0),a));}
  if(id<11.5)return M(mix(vec3(.45,.30,.92),vec3(.42,.28,.30),a),.22,vec3(.6,.4,1.),1.1,vec3(.07,.03,.17)*(1.-a));
  return M(vec3(.30,.80,.95),.12,vec3(.4,.9,1.),1.5,vec3(.03,.13,.17)*(1.-a));}
vec3 LD(){return normalize(vec3(-.55,.62,.85));}
void cam(out vec3 ro,out vec3 ta,out float f,out float foc){f=2.05;
#if MODO==0
  float e=ex(T/1.1);ro=vec3(.9-.34*T,-.55+.10*T,2.6+1.7*e);ta=vec3(.05,-.25,0);
#else
  ro=vec3(-.55+.22*T,.10,4.9+.22*T);ta=vec3(0,-.10,0);
#endif
  foc=length(ro-vec3(0,ta.y,0.));}
vec3 fondo(vec3 d){return vec3(.01,.05,.08);}
#endif
#if S==2 // ------------------ frasco y capsulas. MODO 0 cae el frasco, 1 tres capsulas con agua, 2 cierre
float JY; const int NC=13;
vec3 CP[13]; mat3 CR[13];
mat3 gy(float a){float c=cos(a),s=sin(a);return mat3(c,0,-s,0,1,0,s,0,c);} mat3 gz(float a){float c=cos(a),s=sin(a);return mat3(c,s,0,-s,c,0,0,0,1);} mat3 gx(float a){float c=cos(a),s=sin(a);return mat3(1,0,0,0,c,s,0,-s,c);}
void poseK(float l){
#if MODO==1
  JY=0.;for(int i=0;i<3;i++){float f=float(i),u=T-.10-.22*f;float k=1.-exp(-max(u,0.)*7.)*cos(max(u,0.)*13.);if(u<0.)k=0.;CP[i]=vec3(-.58+.50*f,.62-.62*f+.04*sin(T*1.7+f*2.),.25*(f-1.))+vec3(0,(1.-k)*3.2,0);CR[i]=gz(.75+.12*sin(T*1.1+f))*gx(T*.9+f*2.1)*gy(.35*sin(T+f));}
#else
  float j=cl((T-.10)/.50);JY=MODO==3?9.:MODO==0?(T<.10?9.:3.4*(1.-j*j)+.12*exp(-max(T-.6,0.)*5.)*abs(sin((T-.6)*13.))*step(.6,T)):0.;
  vec2 L[13]=vec2[13](vec2(-1.22,.55),vec2(-.86,1.02),vec2(-.42,1.18),vec2(.06,1.30),vec2(.52,1.12),vec2(.95,.98),vec2(1.26,.50),vec2(-1.58,1.05),vec2(-.62,1.62),vec2(.30,1.72),vec2(.86,1.50),vec2(1.52,1.08),vec2(-1.18,1.55));
  for(int i=0;i<13;i++){float f=float(i);float t0=MODO==3?-.30+.15*f:.55+.085*f,u=(T-t0)/.42;float k=MODO==2?1.:cl(u);float y=MODO==2?0.:T<t0?9.:3.9*(1.-k*k)+.16*exp(-max(T-t0-.42,0.)*6.)*abs(sin((T-t0-.42)*12.))*step(t0+.42,T);
    float s=MODO==2?0.:(1.-k)*5.+.25*exp(-max(T-t0-.42,0.)*5.)*sin((T-t0)*20.)*step(t0+.42,T);CP[i]=vec3(L[i].x,-.885+y,L[i].y);CR[i]=gy(h1(f+3.)*6.28)*gz(s)*gy(s*.6);}
#if MODO==3
  CP[12]=vec3(.02,1.22-.05*T,4.85);CR[12]=gz(.7+.35*T)*gy(.5*T);
#endif
#endif
}
float caps(vec3 q){float r=.115+.0035*ss(-.004,.004,q.x);q.x-=clamp(q.x,-.165,.165);return length(q)-r;}
float rcy(vec3 p,float r,float a,float b,float k){vec2 d=vec2(length(p.xz)-r,abs(p.y-(a+b)*.5)-(b-a)*.5)+k;return min(max(d.x,d.y),0.)+length(max(d,0.))-k;}
vec2 frasco(vec3 p){p.y-=JY;float b=length(p-vec3(0,.4,0))-1.75;if(b>.4)return vec2(b,1.);
  float d=rcy(p,.80,-1.,1.20,p.y>.1?.34:.10);d=smin(d,rcy(p,.50,.9,1.42,.03),.06);d=min(d,rcy(p,.545,1.24,1.31,.03));
  float a=atan(p.x,p.z);float l=length(p.xz);float c=rcy(p,.575+.009*cos(a*72.)*ss(1.40,1.46,p.y)*ss(1.86,1.80,p.y),1.35,1.88,.055);return U(vec2(d,1.),vec2(c*.8,3.));}
vec2 gotas(vec3 p){float r=1e3;for(int i=0;i<12;i++){float f=float(i);vec3 c=vec3(1.9*h1(f)-.95,mod(3.4*h1(f+5.)+T*(.12+.2*h1(f+2.)),3.4)-1.7,1.3*h1(f+7.)-.75);c.x+=.05*sin(T*2.+f);float s=.035+.085*h1(f+11.)*h1(f+1.);r=min(r,el(p-c,vec3(s)*(1.+.08*sin(T*5.+f+vec3(0,2,4)))));}return vec2(r,9.);}
vec2 map(vec3 p){vec2 r=vec2(1e3,0.);
#if MODO==1
  if(SH<.5)r=gotas(p);for(int i=0;i<3;i++){float s=1.9;vec3 q=(p-CP[i]);float b=length(q)-.62;if(b<.3){q=q*CR[i]/s;r=U(r,vec2(caps(q)*s,2.));}else r=U(r,vec2(b,2.));}
#else
#if MODO!=3
  r=frasco(p);
#endif
  for(int i=0;i<13;i++){vec3 q=p-CP[i];float b=length(q)-.30;if(b<.25)r=U(r,vec2(caps(q*CR[i]),2.));else r=U(r,vec2(b,2.));}
#endif
  return r;}
vec2 mapD(vec3 p){return map(p);}
M mat(vec3 p,float id){
  if(id<1.5){vec3 q=p-vec3(0,JY,0);float a=atan(q.x,q.z)-(MODO==0?.55*exp(-max(T-.6,0.)*2.2)-.10:.10*sin(T*.8));vec2 u=vec2(a/(2.*PI)+.5,(.86-q.y)/1.72);vec3 k=vec3(.88,.88,.90);float w=1.;if(length(q.xz)>.74&&u.y>0.&&u.y<1.&&abs(a)<2.9){k=textureLod(B,vec2(u.x,u.y*1490./1690.),0.).rgb;}return M(k*.95,.20,vec3(.5,.5,.6),1.05,k*.035);}
  if(id<2.5)return M(vec3(.90,.89,.86),.22,vec3(.8,.75,.65),1.1,vec3(.03));
  return M(vec3(.90,.90,.92),.30,vec3(.6,.6,.7),.9,vec3(.02));}
vec3 LD(){return normalize(vec3(-.55,.85,.85));}
void cam(out vec3 ro,out vec3 ta,out float f,out float foc){f=2.35;
#if MODO==0
  ro=vec3(.55-.14*T,1.0,8.5-.16*T);ta=vec3(0,.22,0);foc=length(ro)-.8;
#elif MODO==3
  ro=vec3(.35-.16*T,2.1-.10*T,7.2-.18*T);ta=vec3(0,-.25,1.);foc=length(ro-vec3(0,1.2,4.85));
#elif MODO==1
  ro=vec3(.35-.10*T,.10,5.0-.10*T);ta=vec3(0,.0,0);f=2.2;foc=length(ro)-.2;
#else
  ro=vec3(.14*sin(T*.6),.80,11.4-.10*T);ta=vec3(0,-.42,0);foc=length(ro)-.8;
#endif
}
vec3 fondo(vec3 d){vec2 q=d.xy/max(abs(d.z),.2);vec2 o=vec2(0,MODO==0?.0:.03);float l=length(q-o);vec3 c=mix(vec3(.52,.27,.98),vec3(.055,.014,.15),ss(.0,.50,l));
#if MODO==1
  c=mix(vec3(.22,.62,1.0),vec3(.035,.05,.22),ss(.0,.52,l));
#endif
#if MODO==3
  c=mix(vec3(.80,.10,.09),vec3(.10,.008,.02),ss(.0,.50,l));
#endif
  for(int i=0;i<16;i++){float f=float(i);vec2 o=vec2(h1(f)-.5,fract(h1(f+5.)+T*.03*(1.+h1(f+2.)))-.5)*vec2(.62,1.15);float r=.010+.032*h1(f+8.);c+=vec3(.45,.36,.70)*ss(r,r*.82,length(q-o))*(.10+.18*h1(f+3.));}return c;}
#if MODO!=1
#define SUELO -1.01
#endif
#endif

#if S==3 // ------------------ calendario: los dias se voltean en ola
void poseK(float l){}
vec3 celda(vec3 p,out vec2 c,out float g){c=floor(p.xy+.5);float n=c.x+2.+5.*(3.-c.y);float t0=.10+.060*n;float u=(T-t0)/.42;g=PI*(u<=0.?0.:1.-exp(-u*5.)*cos(u*7.));if(n<-.5||n>29.5||abs(c.x)>2.5)g=0.;vec3 q=p-vec3(c,0.);q.z-=.22*exp(-pow((u-.35)*3.,2.));q.yz=rot(g)*q.yz;return q;}
vec2 map(vec3 p){if(p.z>.75)return vec2(p.z-.5,1.);vec2 c;float g;vec3 q=celda(p,c,g);float d=length(max(abs(q)-vec3(.43,.43,.045)+.04,0.))-.04;if(abs(c.x)>2.5||c.y>3.5||c.y<-2.5)d=.3;vec2 r=vec2(d*.8,1.);vec2 e=.5-abs(p.xy-c);if(abs(c.x)>2.5||c.y>3.5||c.y<-2.5){vec2 o=max(abs(p.xy-vec2(0,.5))-vec2(2.5,3.),0.);r.x=length(o)+.08;}else r.x=min(r.x,min(e.x,e.y)+.06);r=U(r,vec2(p.z+.62,2.));return r;}
vec2 mapD(vec3 p){return map(p);}
M mat(vec3 p,float id){if(id>1.5)return M(vec3(.16,.07,.34),.5,vec3(.4,.2,.8),.4,vec3(.01,.003,.025));vec2 c;float g;vec3 q=celda(p,c,g);float n=c.x+2.+5.*(3.-c.y);bool ok=true;
  if(q.z>0.||!ok){vec3 k=vec3(.90,.89,.94);if(ok&&q.z>.03){vec2 u=vec2(q.x,-q.y)/.62+.5;if(u.x>0.&&u.x<1.&&u.y>0.&&u.y<1.){float x=(n+u.x)*136./4096.,y=(1495.+u.y*190.)/1690.;k=textureLod(B,vec2(x,y),0.).rgb;}}return M(k*.92,.34,vec3(.5,.4,.8),.45,vec3(0));}
  vec2 v=vec2(q.x,-q.y);float ch=min(sg(v,vec2(-.17,.0),vec2(-.045,-.13)),sg(v,vec2(-.045,-.13),vec2(.19,.14)));vec3 k=mix(vec3(.97),mix(vec3(.24,.05,.62),vec3(.05,.52,.82),cl(.5+q.y*.9)),ss(.040,.050,ch));return M(k,.26,vec3(.5,.4,1.),.6,k*.10);}
vec3 LD(){return normalize(vec3(.95,.25,.85));}
void cam(out vec3 ro,out vec3 ta,out float f,out float foc){ro=vec3(1.5-.45*T,-3.1+.25*T,9.3-.12*T);ta=vec3(0,.42,0);f=1.62;foc=length(ro-vec3(0,.4,0));}
vec3 fondo(vec3 d){return vec3(.06,.02,.14);}
#endif

// ---------------------------------------- luz comun
vec3 nor(vec3 p,float e){vec2 k=vec2(1,-1);return normalize(k.xyy*mapD(p+k.xyy*e).x+k.yyx*mapD(p+k.yyx*e).x+k.yxy*mapD(p+k.yxy*e).x+k.xxx*mapD(p+k.xxx*e).x);}
float ao(vec3 p,vec3 n){float o=0.,s=1.;for(int i=1;i<=4;i++){float h=.04*float(i*i);o+=(h-map(p+n*h).x)*s;s*=.55;}return cl(1.-1.1*o);}
float som(vec3 p,vec3 l,float mx){float r=1.,t=.05+.05*fract(J+h1(dot(gl_FragCoord.xy,vec2(.7131,.3917))));SH=1.;for(int i=0;i<16;i++){float h=map(p+l*t).x;r=min(r,8.*h/t);t+=clamp(h,.05,.32);if(r<.02||t>mx)break;}SH=0.;return cl(r);}
float ggx(vec3 n,vec3 v,vec3 l,float r){vec3 h=normalize(v+l);float a=r*r,a2=a*a,d=cl(dot(n,h));d=d*d*(a2-1.)+1.;float k=cl(dot(l,h));return a2/(PI*d*d*max(.1,k*k)*(r*4.+2.))*3.14;}
vec3 luz(vec3 p,vec3 n,vec3 v,M m){vec3 L=LD();float at=S==0?1.55:S==1?1.5:1.75;float sh=som(p,L,3.);vec3 L2=normalize(vec3(-.95,.25,-.35));
  float a=ao(p,n);float nl=dot(n,L);float tr=cl(map(p-n*.10+L*.12).x*4.+.35);
  vec3 c=m.a*(cl(nl)*sh*at*vec3(1.,.97,.93)+.46*a*mix(vec3(.26,.26,.34),vec3(.72,.76,.84),n.y*.5+.5));
  c+=m.s*m.a*(cl((nl+.55)/1.55)-cl(nl))*at*.6*a+m.s*tr*.06*a*at*.4;c+=ggx(n,v,L,m.r)*cl(nl)*sh*at*m.w*.35;
  float fq=.04+.96*pow(1.-cl(dot(n,v)),5.);c+=env(reflect(-v,n))*fq*m.w*a*.9*(1.-m.r*.6);
#if S==0
  c+=mix(vec3(.25,.65,1.),vec3(1.,.42,.22),BAD)*pow(1.-cl(dot(n,v)),2.5)*cl(dot(n,L2)+.35)*.9*a;
#else
  c+=m.a*vec3(.55,.55,.9)*pow(cl(dot(n,L2)),1.5)*.7*a;
#endif
  return c+m.e;}
vec3 pinta(vec3 ro,vec3 rd,float mx,out float t,out float id){t=.02;id=0.;
#if S==2
  float b=dot(-ro+vec3(0,.4,0),rd);t=MODO==3?.02:max(.02,b-3.4);
#endif
  for(int i=0;i<PASOS;i++){vec2 h=map(ro+rd*t);if(h.x<.0007*t){id=h.y;break;}t+=h.x*.92;if(t>mx)break;}
  if(id>0.){vec3 p=ro+rd*t,n=nor(p,.0014*t+.0006);
#if S==2&&MODO==1
    if(id>8.5){float fq=.04+.96*pow(1.-cl(dot(n,-rd)),4.);return fondo(refract(rd,n,.75))*1.15+env(reflect(rd,n))*fq+ggx(n,-rd,LD(),.10)*.5;}
#endif
    return luz(p,n,-rd,mat(p,id));}t=mx;return fondo(rd);}
void main(){vec2 fc=gl_FragCoord.xy+JJ;vec2 uv=(fc-.5*R)/R.x;vec3 ro,ta;float f,foc;float lado=0.;
#if S==0&&MODO==0
  lado=step(0.,uv.x);float ux=uv.x;uv.x-=lado>.5?.25:-.25;
#endif
  poseK(lado);cam(ro,ta,f,foc);vec3 w=normalize(ta-ro),u=normalize(cross(w,vec3(0,1,.0001))),vv=cross(u,w);vec3 rd=normalize(uv.x*u+uv.y*vv+f*w);
#if S==0
  {mat2 g=rot(-TG);ro.xy=g*ro.xy;rd.xy=g*rd.xy;}
#endif
  float t,id;vec3 c=pinta(ro,rd,26.,t,id);
#if S==0
  {float s=.05,d=piel(ro+rd*s);bool h=false;if(d>.02){for(int i=0;i<70;i++){d=piel(ro+rd*s);if(d<.003*s){h=true;break;}s+=d*.9;if(s>t||s>20.)break;}
    if(h){vec3 p=ro+rd*s;vec2 k=vec2(1,-1);float e=.004;vec3 n=normalize(k.xyy*piel(p+k.xyy*e)+k.yyx*piel(p+k.yyx*e)+k.yxy*piel(p+k.yxy*e)+k.xxx*piel(p+k.xxx*e));float fr=1.-cl(dot(n,-rd));
      vec3 bo=mix(vec3(.20,.62,.95),vec3(1.0,.40,.24),BAD*(PIE?.35+.4*GLO:1.));float al=.10+.62*pow(fr,2.2);c=mix(c,bo*(.16+.95*pow(fr,1.6)),al)+env(reflect(rd,n))*(.012+.16*pow(fr,4.))+ggx(n,-rd,LD(),.34)*.05;}}
    vec3 o=vec3(.05,-.36,0)-ro;float b=dot(o,rd),dd=dot(o,o)-b*b;c+=vec3(1.35,.17,.05)*GLO*BAD*(.55*exp(-dd*5.5)+.18*exp(-dd*1.1))*(MODO==1?.45:1.);
#if MODO==0
    c=mix(c,vec3(1.6),ss(.0042,.0022,abs(ux)));
#endif
  }
#endif
#ifdef SUELO
  if(id<.5&&rd.y<-.001){float tf=(SUELO-ro.y)/rd.y;vec3 p=ro+rd*tf;float ds=length(p.xz);vec3 pf=mix(vec3(.30,.17,.56),vec3(.035,.010,.085),ss(.3,5.5,ds));if(MODO==3)pf=mix(vec3(.50,.06,.06),vec3(.07,.006,.014),ss(.3,5.5,ds));float oc=ss(.72,1.7,ds);if(JY<3.)pf*=mix(.2,1.,mix(1.,oc,cl(1.-JY*.4)));for(int i=0;i<13;i++){if(CP[i].y<1.)pf*=mix(1.,ss(.04,.30,length(p.xz-CP[i].xz)),.6*cl(1.-(CP[i].y+.885)));}
    vec3 rr=reflect(rd,vec3(0,1,0));rr.x+=.010*(n3(vec3(p.xz*16.,1.))-.5);rr=normalize(rr);float t2,i2;vec3 k=pinta(p+vec3(0,.004,0),rr,9.,t2,i2);if(i2>.5)pf=mix(pf,k,.30*exp(-(p.y+rr.y*t2-SUELO)*.9));float ho=ss(6.,15.,tf);c=mix(pf,c,ho);t=min(tf,26.);}
#endif
  O=vec4(max(c,0.),clamp((t-foc)/max(t,.1),-1.,1.)*.5+.5);}
