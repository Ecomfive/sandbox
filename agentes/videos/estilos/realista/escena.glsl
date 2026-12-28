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
vec3 env(vec3 d){vec3 c=mix(vec3(.24,.15,.09),vec3(.50,.46,.41),ss(-.3,.7,d.y));c+=vec3(3.6,3.5,3.2)*ss(.30,.36,-d.x)*ss(.02,.05,abs(d.z-.25)-.0)*ss(.62,.55,abs(d.z-.25))*ss(-.02,.05,d.y)*ss(.86,.78,d.y)*ss(.02,.035,abs(d.y-.42));return c;}
#else
vec3 env(vec3 d){vec3 c=mix(vec3(.02),vec3(.10,.11,.12),ss(-.4,1.,d.y));c+=vec3(3.0,2.9,2.7)*ss(.50,.62,d.x)*ss(.92,.80,d.x)*ss(.62,.50,abs(d.y-.25));c+=vec3(1.0,1.2,1.5)*ss(.72,.86,-d.x)*ss(.7,.3,abs(d.y));return c;}
#endif

#if S==0||S==5 // ------------------ rodilla. MODO 0 pantalla partida, 1 dentro de la desgastada, 2 dentro de la sana, 3 sana en marcha, 4 escalon, 5 pausa en el escalon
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
#if S!=5
  // cartilago
  if(nj<1.1){float tk=mix(.068,.014,BAD);float z=BAD>.1?.03*BAD*ss(.35,.62,n3(q*vec3(7.,7.,5.)+9.)):0.;float cf=smin(kc,kt,.10)-tk+z;cf=smax(cf,dot(q.xy,vec2(-.36,.93))-.17,.05);cf=smax(cf,-mu+.02,.05);r=U(r,vec2(cf,2.));
    vec3 s=vec3(t.xy,abs(t.z));float m=el(s-vec3(-.04,-.468,.25),vec3(.39,mix(.088*(1.-.30*SQ),.030,BAD),.255*(1.+.06*SQ)));m=smax(m,-(kc-tk-mix(.012,.0,BAD)),.02);r=U(r,vec2(m*.8,2.));
    r=U(r,vec2(el(p-PAT+vec3(.10,.0,0),vec3(.07,.20,.18)),2.));}
  // tendones
  float te=cx(vec3(p.xy,p.z*.55),PAT+vec3(.02,-.18,0),vec3(.33,-1.02,0),.062,.058);vec3 a=vec3(q.xy,q.z*.55);vec3 pq=aF(PAT);te=min(te,cx(a,pq+vec3(.02,.17,0),vec3(.33,1.7,0),.068,.095));te=min(te,cx(a,vec3(.33,1.7,0),vec3(.10,6.,0),.095,.24));r=U(r,vec2(te*.8,3.));
#if MODO<2||MODO==6
  if(BAD>.5){float tj=MODO==0?T-1.10:MODO==6?(T<.35?-1.:T<1.05?T-.35:T<1.80?T-1.05:T-1.80):mod(T,.8)+.02;vec3 o=vec3(.24,-.36,.30);if(tj>0.&&length(p-o)<1.4)for(int i=0;i<9;i++){float f=float(i);float u=tj-.035*f;if(MODO==0&&u>.62)u=mod(u,.62);if(u<0.)continue;vec3 v=vec3(.9*h1(f)+.15,1.0*h1(f+4.)-.1,1.5*h1(f+9.)-.35);vec3 c=o+v*u*(MODO==1?.35:1.)-vec3(0,1.3*u*u*(MODO==1?.3:1.),0);r=U(r,vec2(length(p-c)-(.007+.013*h1(f+2.))*(1.-.6*cl(u/.62)),4.));}}
#endif
#endif
  r.x*=.86;return r;}
float esca(vec3 p){float s=1e3;for(int i=0;i<3;i++){float f=float(i)-1.;vec3 c=vec3(-1.05+2.9*f+4.,-4.30+1.55*f-3.,0.);vec3 b=abs(p-c)-vec3(4.,3.-.04,2.6);s=min(s,length(max(b,0.))+min(max(b.x,max(b.y,b.z)),0.)-.04);}return s;}
vec2 mapD(vec3 p){vec2 r=map(p);if(r.y<1.5){float o=n3(p*vec3(34.,22.,34.));r.x+=.0035*n3(p*vec3(9.,5.,9.))+.0022*o+.0035*ss(.80,.90,n3(p*vec3(52.,38.,52.)))+.006*BAD*n3(p*38.)*ss(1.1,.4,length(p.xy));}else if(r.y>1.5&&r.y<2.5)r.x+=mix(.0010,.014,BAD)*n3(p*mix(9.,15.,BAD))+BAD*.0035*n3(p*vec3(70.,24.,70.));else if(r.y<3.5){vec3 q=aF(p);r.x+=.0007*sin(q.z*230.+9.*n3(p*vec3(5.,1.2,5.)))+.0010*n3(p*vec3(60.,3.5,60.));}return r;}
M mat(vec3 p,float id){float nj=length(p.xy);
  if(id<1.5){float f=fbm(p*vec3(3.,1.7,3.));vec3 c=mix(vec3(.50,.39,.25),vec3(.80,.72,.57),f*1.35);c=mix(c,vec3(.36,.22,.12),.55*ss(.52,.74,fbm(p*vec3(6.,3.,6.)+4.)));c*=1.-.28*ss(.80,.90,n3(p*vec3(52.,38.,52.)));c=mix(c,vec3(.52,.20,.12),(.55*BAD+.15)*ss(1.1,.3,nj)*ss(.40,.66,fbm(p*5.+2.)));return M(c,.52,vec3(.9,.6,.4),.45,vec3(0));}
  if(id<2.5){float f=fbm(p*6.);vec3 h=mix(vec3(.40,.47,.51),vec3(.58,.64,.66),f*1.2),b=mix(vec3(.48,.36,.20),vec3(.72,.62,.44),f*1.2);return M(mix(h,b,BAD),mix(.15,.38,BAD),vec3(.8,.9,1.),mix(1.5,.45,BAD),vec3(0));}
  if(id<3.5){float f=n3(p*vec3(22.,2.5,22.));return M(mix(vec3(.60,.52,.46),vec3(.72,.66,.60),f)*mix(vec3(1.),vec3(.95,.70,.64),ss(.9,2.2,p.y)*.8),.42,vec3(1.,.6,.5),.45,vec3(0));}
  return M(vec3(.80,.70,.54),.6,vec3(.6,.4,.2),.3,vec3(0));}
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
vec3 fondo(vec3 d){float l=length(d.xy+vec2(-.05,.02));return mix(vec3(.115,.125,.135),vec3(.012,.013,.016),ss(.0,.45,l));}
#endif

#if S==6 // ------------------ camara de artroscopia dentro de la rodilla. MODO 0 cartilago gastado, 1 sano
float gas(vec3 p){return MODO==0?ss(.40,.58,n3(p*2.3+vec3(1.7,0.,4.))):0.;}
float hebras(vec3 p,float y0,float g,float si){float r=1e3;if(g<.03)return r;float G=.050;vec2 c=floor(p.xz/G);float h=h1(dot(c,vec2(1.3,7.7)));float y=(p.y-y0)*si;float L=(.012+.055*h*h)*g;vec2 q=p.xz-(c+.5+.35*(vec2(h1(h*7.),h1(h*13.))-.5))*G;float k=cl(y/max(L,.01));q-=vec2(.020*sin(T*1.6+c.x*.35)+.03*(h1(h*3.)-.5),.014*cos(T*1.3+c.y*.4)+.02*(h1(h*17.)-.5))*k*k;r=length(q)-.0026*(1.-.6*k);return max(r,max(y-L,-y-.03));}
vec2 map(vec3 p){float g=gas(p);float rug=g*(.030*n3(p*vec3(26.,9.,26.))+.018*n3(p*55.)+.012*n3(p*110.));
  float f=length(p-vec3(0,1.74,-.1))-1.6;float yf=1.74-sqrt(max(2.56-dot(p.xz-vec2(0,-.1),p.xz-vec2(0,-.1)),.04));f+=g*.05-rug;
  float yt=-.17+.040*dot(p.xz,p.xz);float t=(p.y-yt)*.96+g*.045-rug;vec2 r=U(vec2(f,1.),vec2(t,2.));
  if(MODO==0){r=U(r,vec2(hebras(p,yt-g*.04,g,1.)*.75,3.));r=U(r,vec2(hebras(p+vec3(.05),yf+g*.04+.05,g,-1.)*.75,3.));}
  float R1=length(p.xz-vec2(0,-.15)),a=R1-.62;float me=smax(abs(p.y-.02-.10*a)-(.015+.30*max(a,-.02)),-a,.05);me=smax(me,p.z+.02+.12*sin(p.x*2.+.6),.10);if(MODO==0)me+=.05*n3(p*vec3(14.,30.,14.))*ss(.2,.0,a);r=U(r,vec2(me*.8,4.));
  float w=1.95-length(p.xz)+.16*n3(p*3.1)+.05*n3(p*11.);r=U(r,vec2(w*.7,5.));
  for(int i=0;i<7;i++){float k=float(i);vec3 c=vec3(1.1*h1(k)-.55+.05*sin(T*.7+k),.02+.22*h1(k+3.)+.03*sin(T+k*2.),.75-1.0*h1(k+6.)+.06*T);r=U(r,vec2(el(p-c,vec3(.010,.006,.014)*(MODO==0?1.5:.6)),6.));}
  return r;}
vec2 mapD(vec3 p){vec2 r=map(p);if(r.y<2.5)r.x-=.0022*n3(p*22.)+.0007*n3(p*70.);else if(r.y>3.5&&r.y<4.5)r.x-=.004*n3(p*vec3(12.,60.,12.));else if(r.y>4.5&&r.y<5.5)r.x-=.02*n3(p*24.);return r;}
M mat(vec3 p,float id){float g=gas(p);
  if(id<2.5){float f=fbm(p*4.);vec3 c=mix(vec3(.80,.78,.72),vec3(.93,.92,.88),f*1.3);vec3 b=mix(vec3(.74,.50,.36),vec3(.88,.72,.54),n3(p*9.));b=mix(b,vec3(.80,.36,.28),.7*ss(.55,.80,n3(p*13.+3.)));return M(mix(c,b,ss(.35,.95,g)),mix(.17,.30,g),vec3(1.,.75,.6),mix(1.,.7,g),vec3(0));}
  if(id<3.5)return M(vec3(.95,.92,.84),.35,vec3(1.,.9,.7),.8,vec3(0));
  if(id<4.5)return M(mix(vec3(.86,.78,.62),vec3(.95,.90,.78),n3(p*vec3(5.,20.,5.))),.22,vec3(1.,.7,.5),1.,vec3(0));
  if(id<5.5){float v=ss(.10,.0,abs(n3(p*5.)-.5));return M(mix(mix(vec3(.80,.38,.30),vec3(.93,.62,.50),n3(p*7.)),vec3(.62,.07,.06),v*.7),.25,vec3(1.,.3,.2),1.,vec3(0));}
  return M(vec3(.95,.92,.85),.4,vec3(1.),.6,vec3(0));}
void poseK(float l){}
vec3 LD(){return vec3(0,0,1);}
void cam(out vec3 ro,out vec3 ta,out float f,out float foc){
#if MODO==0
  float k=ex(T/1.2);ro=mix(vec3(.55,.42,1.72),vec3(.20-.05*T,.17,1.16-.045*T),k)+.006*vec3(sin(T*3.1),cos(T*2.3),0);ta=vec3(-.05+.03*T,-.03,0);
#else
  ro=vec3(-.34+.17*T,.16+.01*sin(T*2.),1.24-.05*T)+.004*vec3(sin(T*2.7),cos(T*2.1),0);ta=vec3(.05,.0,-.1);
#endif
  f=.92;foc=1.0;}
vec3 fondo(vec3 d){return vec3(.02,.006,.005);}
#endif

#if S==1 // ------------------ fibras de colageno como en microscopio electronico. MODO 0 densas, 1 ralas y rotas
void poseK(float l){}
float D(){return MODO==0?0.:ss(.35,3.0,T);}
vec3 fibr(vec3 p,int k,out float id,out float lx){float fk=float(k);float a=-.35+.62*fk-1.55*step(1.5,fk)+.5*step(2.5,fk);vec2 q=rot(a)*p.xy;float dd=D();float y=q.y+fk*.21+.05*sin(q.x*1.3+fk*2.)+.022*sin(q.x*3.7+fk)+dd*.13*sin(q.x*2.1+floor(q.y/.5)*2.1+fk*1.7+.25*T);float G=.235;float i=floor(y/G+.5);id=h1(i*3.7+fk*17.3+2.);lx=q.x;return vec3(y-i*G-.03*(id-.5),p.z+.05+.20*fk+.05*sin(q.x*1.7+i*2.4)+.10*(h1(i+fk*9.)-.5)+dd*.22*h1(i*5.+fk),i);}
vec2 map(vec3 p){vec2 r=vec2(p.z+1.7,5.);if(p.z>.45)return vec2(p.z-.25,5.);float dd=D();
  for(int k=0;k<5;k++){float id,lx;vec3 e=fibr(p,k,id,lx);float R1=(.082+.040*id)*(1.-.50*dd);float l=length(e.xy)-R1;if(id<.62*ss(.0,.6,dd)){float g=1.05*ss(id*.6,.45+id*.6,dd);float u=abs(mod(lx-id*9.,3.1)-1.55);l=smax(l,g-u+.05*sin(e.x*70.),.05);}r=U(r,vec2(l*.62,10.));}
  return r;}
vec2 mapD(vec3 p){vec2 r=map(p);if(r.y>9.5){float m=9.,b=0.;for(int k=0;k<5;k++){float id,lx;vec3 e=fibr(p,k,id,lx);float l=length(e.xy)-(.082+.04*id)*(1.-.5*D());if(l<m){m=l;b=sin(lx*58.+id*20.);}}r.x-=.0024*b+.003*n3(p*42.);}else r.x+=.2*n3(p*2.)+.03*n3(p*14.);return r;}
M mat(vec3 p,float id){return M(vec3(.62+.25*n3(p*6.))*(id<6.?.45:1.),.7,vec3(1),.2,vec3(0));}
vec3 LD(){return normalize(vec3(-.65,.70,.55));}
void cam(out vec3 ro,out vec3 ta,out float f,out float foc){f=2.05;
#if MODO==0
  float e=ex(T/1.2);ro=vec3(.55-.22*T,-.35+.08*T,1.9+1.25*e);
#else
  ro=vec3(-.25+.12*T,-.05,3.20+.10*T);
#endif
  ta=vec3(ro.x*.35,-.1,0);foc=length(ro-vec3(0,ta.y,0.));}
vec3 fondo(vec3 d){return vec3(.02);}
#endif

#if S==2||S==3
float madera(vec2 x,out float ju){float i=floor(x.y/.92);float v=x.y-i*.92;ju=ss(.022,.004,min(v,.92-v));float w=fbm(vec3(x.x*.55+i*5.3,x.y*3.2,i*2.7));return cl(.50*fbm(vec3(x.x*1.1+i*9.,x.y*17.+w*5.,i))+.55*(.5+.5*sin(w*34.+x.y*7.))*.55+.18*n3(vec3(x.x*6.,x.y*90.,i)));}
vec3 cmad(vec2 x){float j;float m=madera(x,j);return mix(vec3(.17,.085,.040),vec3(.55,.345,.185),m*1.15)*(1.-.75*j)*(.86+.28*h1(floor(x.y/.92)+3.));}
vec3 LS(){return normalize(vec3(-.80,.72,.42));}
float sol(vec3 p){vec3 L=LS();vec3 q=p+L*((-5.-p.x)/L.x);vec2 w=q.zy;float b=.05;float pa=ss(.0,b,abs(mod(w.x+.55+.03*T,1.9)-.95)-.09)*ss(.0,b,abs(mod(w.y+.2,2.5)-1.25)-.09);float ho=ss(.40,.56,fbm(vec3(w*1.05,T*.10)+4.));return pa*mix(.30,1.,ho);}
#endif

#if S==2 // ------------------ mesa de madera junto a la ventana. MODO 0 llega el frasco, 1 tres capsulas en un plato, 2 cierre
float JY; vec3 CP[13]; mat3 CR[13]; bool SG=false;
mat3 gy(float a){float c=cos(a),s=sin(a);return mat3(c,0,-s,0,1,0,s,0,c);} mat3 gz(float a){float c=cos(a),s=sin(a);return mat3(c,s,0,-s,c,0,0,0,1);}
void poseK(float l){
#if MODO==1
  JY=0.;for(int i=0;i<3;i++){float f=float(i),t0=.14+.22*f,u=T-t0;float y=u<0.?3.2*(-u/.30)*(1.+.0)+0.:.20*exp(-u*6.)*abs(sin(u*13.));vec2 x=vec2(-.36+.36*f,.30-.24*f+.10*float(i==1));CP[i]=vec3(x.x,-.825+y,x.y)+vec3(.05*exp(-max(u,0.)*3.),0,0);CR[i]=gy(.55+1.1*f+.5*exp(-max(u,0.)*3.5))*gz(u<0.?u*9.:.30*exp(-u*6.)*sin(u*22.));}
#else
  float j=cl(T/.60);JY=MODO==0?1.35*(1.-j*j)+.05*exp(-max(T-.6,0.)*7.)*abs(sin((T-.6)*16.))*step(.6,T):0.;
  vec2 L[13]=vec2[13](vec2(-1.22,.55),vec2(-.86,1.02),vec2(-.42,1.18),vec2(.06,1.30),vec2(.52,1.12),vec2(.95,.98),vec2(1.26,.50),vec2(-1.58,1.05),vec2(-.62,1.62),vec2(.30,1.72),vec2(.86,1.50),vec2(1.52,1.08),vec2(-1.18,1.55));
  for(int i=0;i<13;i++){float f=float(i);float t0=.55+.085*f,u=(T-t0)/.42;float k=MODO==2?1.:cl(u);float y=MODO==2?0.:T<t0?9.:3.9*(1.-k*k)+.12*exp(-max(T-t0-.42,0.)*6.)*abs(sin((T-t0-.42)*12.))*step(t0+.42,T);float s=MODO==2?0.:(1.-k)*5.+.25*exp(-max(T-t0-.42,0.)*5.)*sin((T-t0)*20.)*step(t0+.42,T);CP[i]=vec3(L[i].x,-.895+y,L[i].y);CR[i]=gy(h1(f+3.)*6.28)*gz(s)*gy(s*.6);}
#endif
}
float caps(vec3 q){float r=.115+.0035*ss(-.004,.004,q.x);q.x-=clamp(q.x,-.165,.165);return length(q)-r;}
float rcy(vec3 p,float r,float a,float b,float k){vec2 d=vec2(length(p.xz)-r,abs(p.y-(a+b)*.5)-(b-a)*.5)+k;return min(max(d.x,d.y),0.)+length(max(d,0.))-k;}
vec2 frasco(vec3 p){p.y-=JY;float b=length(p-vec3(0,.4,0))-1.75;if(b>.4)return vec2(b,1.);
  float d=rcy(p,.80,-1.,1.20,p.y>.1?.34:.10);d=smin(d,rcy(p,.50,.9,1.42,.03),.06);d=min(d,rcy(p,.545,1.24,1.31,.03));
  float a=atan(p.x,p.z);float c=rcy(p,.575+.009*cos(a*72.)*ss(1.40,1.46,p.y)*ss(1.86,1.80,p.y),1.35,1.88,.055);return U(vec2(d,1.),vec2(c*.8,3.));}
#if MODO==1
const vec3 VA=vec3(.62,0,-1.35);
#else
const vec3 VA=vec3(1.42,0,-.95);
#endif
vec2 map(vec3 p){vec2 r=vec2(1e3,0.);
#if MODO==1
  {vec3 q=p-vec3(0,0,.12);float l=length(q.xz);float d=rcy(q,.86,-1.01,-.94,.02);d=smin(d,length(vec2(l-.88,q.y+.915))-.030,.06);r=vec2(d,6.);for(int i=0;i<3;i++){vec3 k=p-CP[i];float b=length(k)-.30;r=U(r,vec2(b<.25?caps(k*CR[i]):b,2.));}}
#else
  r=frasco(p);for(int i=0;i<13;i++){vec3 q=p-CP[i];float b=length(q)-.30;if(b<.25)r=U(r,vec2(caps(q*CR[i]),2.));else r=U(r,vec2(b,2.));}
#endif
  if(!SG)r=U(r,vec2(rcy(p-VA,.47+.05*(p.y+1.)*.7,-1.005,.42,.03),5.));return r;}
vec2 mapD(vec3 p){vec2 r=map(p);if(r.y>1.5&&r.y<2.5)r.x+=.0006*n3(p*60.);else if(r.y>5.5)r.x+=.0016*n3(p*9.)+.0006*n3(p*50.);return r;}
M mat(vec3 p,float id){
  if(id<1.5){vec3 q=p-vec3(0,JY,0);float a=atan(q.x,q.z)-(MODO==0?.35*exp(-max(T-.6,0.)*2.2)-.08:-.10+.03*T);vec2 u=vec2(a/(2.*PI)+.5,(.86-q.y)/1.72);vec3 k=vec3(.86,.86,.87);if(length(q.xz)>.74&&u.y>0.&&u.y<1.&&abs(a)<2.9)k=textureLod(B,vec2(u.x,u.y*1490./1690.),0.).rgb;return M(k*.88,.24,vec3(.5,.5,.55),.95,vec3(0));}
  if(id<2.5)return M(vec3(.86,.845,.80)*(.95+.08*n3(p*40.)),.30,vec3(1.,.9,.75),.8,vec3(0));
  if(id>5.5)return M(mix(vec3(.66,.67,.66),vec3(.74,.75,.73),n3(p*5.))*(1.-.35*ss(.80,.86,n3(p*24.))),.24,vec3(.5),.9,vec3(0));
  return M(vec3(.86,.86,.87),.33,vec3(.6),.8,vec3(0));}
vec3 LD(){return LS();}
void cam(out vec3 ro,out vec3 ta,out float f,out float foc){f=2.35;vec3 h=.008*vec3(sin(T*1.7),cos(T*1.3),0);
#if MODO==0
  ro=vec3(.75-.16*T,1.05,8.7-.16*T)+h;ta=vec3(.05,.20,0);foc=length(ro)-.8;
#elif MODO==1
  ro=vec3(.55-.14*T,1.55-.05*T,4.0-.10*T)+h;ta=vec3(.02,-.62,.0);f=2.0;foc=length(ro-vec3(0,-.85,.15));
#else
  ro=vec3(.35-.06*T,1.15,11.4-.10*T)+h;ta=vec3(0,-.42,0);foc=length(ro)-.8;
#endif
}
vec3 fondo(vec3 d){vec2 q=d.xy/max(-d.z,.15);vec3 c=mix(vec3(.30,.235,.18),vec3(.46,.38,.30),ss(-.3,.6,q.y))*(1.-.45*ss(-.3,.6,q.x));
  float v=ss(.10,.02,abs(q.x+.27)-.13)*ss(.10,.02,abs(q.y-.22)-.30);v*=1.-.55*ss(.030,.004,abs(q.x+.27))-.0;vec3 ve=mix(vec3(1.9,2.0,1.9),vec3(1.0,1.25,.75),ss(.30,.70,fbm(vec3(q*6.,2.))));c=mix(c,ve*1.25,v);
  float es=ss(.022,.006,abs(q.y-.20))*ss(.06,.12,q.x);c=mix(c,vec3(.20,.12,.07),es*.8);
  for(int i=0;i<7;i++){float f=float(i);vec2 o=vec2(.12+.055*f,.245+.02*h1(f));float r=.018+.014*h1(f+2.);c=mix(c,mix(vec3(.30,.36,.20),vec3(.60,.42,.28),h1(f+7.)),.65*ss(r*1.7,r*.5,length((q-o)*vec2(1.,.6))));}
  for(int i=0;i<6;i++){float f=float(i);vec2 o=vec2(.16+.07*h1(f),-.02+.03*f-.02);c=mix(c,mix(vec3(.10,.19,.07),vec3(.24,.36,.14),h1(f+1.)),.7*ss(.055,.012,length((q-o)*vec2(.8,1.3))));}
  return c;}
#define SUELO -1.01
#endif

#if S==3 // ------------------ calendario de papel que se va marcando con rotulador
void poseK(float l){}
vec2 map(vec3 p){float z=.05+.10*pow(ss(2.0,3.8,p.x)*ss(-1.6,-3.4,p.y),1.5);vec3 q=p-vec3(0,.1,z);float d=length(max(abs(q)-vec3(3.72,3.42,.012),0.))-.006;vec2 r=U(vec2(d*.8,1.),vec2(p.z+.02,2.));
  vec3 a=vec3(1.35,-4.05,.17),b=vec3(3.6,-3.55,.17);vec3 e=b-a;float h=dot(p-a,e)/dot(e,e);float c=length(p-a-e*cl(h))-(h<.0?.05:.15-.03*ss(.30,.29,h)*step(.0,h)*0.);r=U(r,vec2(c,h<.34?3.:4.));return r;}
vec2 mapD(vec3 p){vec2 r=map(p);if(r.y<1.5)r.x+=.0015*n3(p*vec3(30.));return r;}
M mat(vec3 p,float id){
  if(id>3.5)return M(vec3(.86,.86,.84),.3,vec3(.5),.8,vec3(0)); if(id>2.5)return M(vec3(.62,.03,.04),.22,vec3(1.,.2,.2),1.,vec3(0));
  if(id>1.5)return M(cmad(p.xy*vec2(.55,.55)+vec2(3.,.3)),.45,vec3(.5),.5,vec3(0));
  vec3 k=vec3(.88,.865,.825)*(.965+.05*fbm(p*7.));vec2 g=p.xy-vec2(-3.5,2.45);float fila=floor(-g.y),col=floor(g.x);vec2 u=vec2(fract(g.x),1.-fract(-g.y));
  if(g.x>0.&&g.x<7.&&g.y<0.&&g.y>-5.){vec2 e=min(u,1.-u);k*=1.-.45*ss(.018,.006,min(e.x,e.y));float n=col+7.*fila;if(n<29.5){vec2 v=(u-vec2(.06,.46))/vec2(.32,.553);if(v.x>0.&&v.x<1.&&v.y>0.&&v.y<1.){vec3 x=textureLod(B,vec2((n+v.x)*110./4096.,(1495.+(1.-v.y)*190.)/1690.),0.).rgb;k*=x;}
      float t0=.12+.060*n,w=cl((T-t0)/.17);vec2 c=u-vec2(.55,.42)+.035*(vec2(h1(n),h1(n+9.))-.5)+.012*(vec2(n3(vec3(u*6.,n)),n3(vec3(u*6.,n+5.)))-.5);vec2 A=vec2(-.26,.02),C=vec2(-.06,-.22),E=vec2(.34,.30);float m=sg(c,A,mix(A,C,cl(w/.35)));if(w>.35)m=min(m,sg(c,C,mix(C,E,cl((w-.35)/.65))));if(w>0.)k=mix(k,vec3(.70,.025,.035)*(.8+.3*n3(vec3(u*22.,n))),.93*ss(.050,.036,m));}}
  else if(g.y>0.&&g.y<.62&&g.x>0.&&g.x<7.){vec2 v=(vec2(u.x,g.y)-vec2(.33,-.02))/vec2(.34,.587);k=mix(k,vec3(.10,.13,.20),.92);if(v.x>0.&&v.x<1.&&v.y>0.&&v.y<1.){float x=textureLod(B,vec2((30.+col+v.x)*110./4096.,(1495.+(1.-v.y)*190.)/1690.),0.).r;k=mix(k,vec3(.9),1.-x);}}
  return M(k,.62,vec3(.8,.7,.5),.25,vec3(0));}
vec3 LD(){return normalize(vec3(-.62,.42,.72));}
void cam(out vec3 ro,out vec3 ta,out float f,out float foc){ro=vec3(1.7-.42*T,-6.0+.25*T,9.0-.12*T);ta=vec3(.0,-.45,0);f=1.18;foc=length(ro-vec3(0,-.2,0));}
vec3 fondo(vec3 d){return vec3(.2,.14,.10);}
#endif

// ---------------------------------------- luz comun
vec3 nor(vec3 p,float e){vec2 k=vec2(1,-1);return normalize(k.xyy*mapD(p+k.xyy*e).x+k.yyx*mapD(p+k.yyx*e).x+k.yxy*mapD(p+k.yxy*e).x+k.xxx*mapD(p+k.xxx*e).x);}
float ao(vec3 p,vec3 n){float o=0.,s=1.,e=S==6?.013:.04;for(int i=1;i<=4;i++){float h=e*float(i*i);o+=(h-map(p+n*h).x)*s*(.04/e);s*=.55;}return cl(1.-1.1*o);}
float som(vec3 p,vec3 l,float mx){float r=1.,t=.05+.05*fract(J+h1(dot(gl_FragCoord.xy,vec2(.7131,.3917))));for(int i=0;i<22;i++){float h=map(p+l*t).x;r=min(r,(S==2?14.:9.)*h/t);t+=clamp(h,.04,.32);if(r<.02||t>mx)break;}return cl(r);}
float ggx(vec3 n,vec3 v,vec3 l,float r){vec3 h=normalize(v+l);float a=r*r,a2=a*a,d=cl(dot(n,h));d=d*d*(a2-1.)+1.;float k=cl(dot(l,h));return a2/(PI*d*d*max(.1,k*k)*(r*4.+2.))*3.14;}
#if S==6
vec3 luz(vec3 p,vec3 n,vec3 v,M m,vec3 ro,float id){vec3 lp=ro+vec3(.03,.05,.0),l=lp-p;float d=length(l);l/=d;float at=.70/(.30+.62*d*d);float a=ao(p,n);float nl=dot(n,l);float w=cl((nl+.35)/1.35);
  vec3 c=m.a*(cl(nl)*.75+w*.35*m.s)*at*a+m.a*vec3(.42,.20,.15)*.55*a*exp(-d*.35);c+=ggx(n,v,l,m.r)*at*m.w*.95*vec3(1.,.98,.95);return c;}
#elif S==1
vec3 luz(vec3 p,vec3 n,vec3 v,M m,vec3 ro,float id){float a=ao(p,n);float e=pow(1.-cl(dot(n,v)),1.6);float g=(.16+.46*cl(dot(n,LD())*.6+.4)+.95*e)*mix(.35,1.,a)*m.a.x*ss(-1.9,.1,p.z);g*=1.15;return g*mix(vec3(.80,.94,1.05),vec3(1.10,.93,.72),D());}
#else
vec3 luz(vec3 p,vec3 n,vec3 v,M m,vec3 ro,float id){vec3 L=LD();float sh=som(p,L,S==0?3.:5.),a=ao(p,n),nl=dot(n,L);
#if S==0||S==5
  vec3 kc=vec3(1.,.93,.84)*1.9;float g=1.;vec3 am=mix(vec3(.10,.09,.09),vec3(.24,.27,.31),n.y*.5+.5);
#elif S==2
  float g=sol(p);vec3 kc=vec3(1.,.86,.66)*3.0*g;vec3 am=mix(vec3(.26,.17,.11),vec3(.42,.43,.45),n.y*.5+.5)+vec3(.20,.21,.22)*cl(-n.x*.6+.3);
#else
  float g=sol(p.xzy*vec3(.8,1.,-.8)+vec3(0,0,.4));vec3 kc=vec3(1.,.88,.70)*2.3*mix(.25,1.,g);vec3 am=vec3(.36,.38,.42);
#endif
  float tr=cl(map(p-n*.10+L*.12).x*4.+.35);
  vec3 c=m.a*(cl(nl)*sh*kc+am*a);c+=m.a*m.s*(cl((nl+.45)/1.45)-cl(nl))*kc*.35*a+m.s*m.a*tr*.03*kc*a;c+=ggx(n,v,L,m.r)*cl(nl)*sh*kc*m.w*.30;
  float fq=.04+.96*pow(1.-cl(dot(n,v)),5.);c+=env(reflect(-v,n))*fq*m.w*a*(1.-m.r*.6);
#if S==0
  vec3 L2=normalize(vec3(-.85,.35,-.55));c+=m.a*vec3(.55,.75,1.)*pow(cl(dot(n,L2)),1.2)*1.5*a+vec3(.6,.8,1.)*ggx(n,v,L2,m.r)*cl(dot(n,L2))*.35*m.w;
#endif
  return c+m.e;}
#endif
vec3 pinta(vec3 ro,vec3 rd,float mx,out float t,out float id){t=.02;id=0.;
#if S==2
  float b=dot(-ro+vec3(0,.4,0),rd);t=max(.02,b-3.4);
#endif
  float mr=S==6?.0011:.0007;for(int i=0;i<(S==6?150:PASOS);i++){vec2 h=map(ro+rd*t);if(h.x<mr*t){id=h.y;break;}t+=h.x*(S==6?.8:.92);if(t>mx)break;}
  if(id>0.){vec3 p=ro+rd*t,n=nor(p,.0014*t+.0006);
    return luz(p,n,-rd,mat(p,id),ro,id);}t=mx;return fondo(rd);}
#if S==2
vec3 mesa(vec3 ro,vec3 rd,inout float t,inout float id,vec3 c){
  if(id>.5||rd.y>-.001)return c;float tf=(SUELO-ro.y)/rd.y;vec3 p=ro+rd*tf;if(p.z<-3.6||tf<0.)return c;t=min(tf,26.);
  vec2 x=p.xz*vec2(.62,.62)+vec2(4.3,2.1);vec3 a=cmad(x);float e=.012;float j0;float h=madera(x,j0);vec3 n=normalize(vec3((h-madera(x+vec2(e,0),j0))*.10,1.,(h-madera(x+vec2(0,e),j0))*.10));
  vec3 L=LS();vec3 q=p+vec3(0,.004,0);float sh=som(q,L,6.);float o=cl(.25+.75*ao(q,vec3(0,1,0)));float g=sol(p);vec3 kc=vec3(1.,.86,.66)*3.0*g*sh;if(!SG&&length(p.xz-VA.xz)<2.5){}
  vec3 k=a*(cl(dot(n,L))*kc+vec3(.34,.33,.33)*o)+ggx(n,-rd,L,.42)*cl(dot(n,L))*kc*.22;
  float fq=.035+.75*pow(1.-cl(dot(vec3(0,1,0),-rd)),5.);k=mix(k,fondo(reflect(rd,n)),fq);
  return k;}
#endif
void main(){vec2 fc=gl_FragCoord.xy+JJ;vec2 uv=(fc-.5*R)/R.x;vec3 ro,ta;float f,foc;poseK(1.);cam(ro,ta,f,foc);
#if S==6
  vec2 uo=uv;uv*=1.+.55*dot(uv,uv);
#endif
  vec3 w=normalize(ta-ro),u=normalize(cross(w,vec3(0,1,.0001))),vv=cross(u,w);vec3 rd=normalize(uv.x*u+uv.y*vv+f*w);
#if S==0||S==5
  {mat2 g=rot(-TG);ro.xy=g*ro.xy;rd.xy=g*rd.xy;}
#endif
  float t=26.,id=0.;vec3 c;
#if S==5
  {float s=max(.1,dot(-ro,rd)-5.),bo=0.,sk=0.,st;s+=.05*fract(J+h1(dot(gl_FragCoord.xy,vec2(.7131,.3917))));for(int i=0;i<120;i++){vec3 p=ro+rd*s;float d=piel(p);if(d>.08){s+=max(d*.85,.05);if(s>24.)break;continue;}st=.055;float h=map(p).x;sk+=st*ss(.03,-.03,d);bo+=st*ss(.022,-.022,h)*(.34+2.5*exp(-abs(h)*19.)+.40*(n3(p*vec3(16.,9.,16.))-.5));s+=st;}
    float te=0.;if(PIE){float q=.1;for(int i=0;i<60;i++){float h=esca(ro+rd*q);if(h<.002*q){vec3 p=ro+rd*q;float e=.01;vec3 n=normalize(vec3(esca(p+vec3(e,0,0))-h,esca(p+vec3(0,e,0))-h,esca(p+vec3(0,0,e))-h)+1e-5);te=.035+.07*pow(1.-cl(abs(dot(n,rd))),2.)+.035*n.y+.02*fbm(vec3(p.x*2.,p.y*2.,p.z*9.));break;}q+=h;if(q>26.)break;}}
    float x=1.-exp(-(bo*1.0+sk*.115));x=max(x,te*exp(-bo*2.)+x*(1.-te));x=.004+.996*x;c=mix(vec3(.002,.005,.010),vec3(.90,1.0,1.08),pow(x,1.45))*1.75;
    vec3 o=vec3(.05,-.36,0)-ro;float b=dot(o,rd),dd=dot(o,o)-b*b;c=mix(c,c*vec3(1.35,.30,.14)+vec3(.34,.03,.0)*x+vec3(.05,.004,0),cl(GLO*BAD*1.1*exp(-dd*4.6)));t=foc;}
#elif S==2
  vec3 mu=vec3(1),su=vec3(0);float tt=0.;
  for(int k=0;k<2;k++){id=0.;float b=dot(-ro+vec3(0,.4,0),rd);t=k==0?max(.02,b-3.4):.02;for(int i=0;i<PASOS;i++){vec2 h=map(ro+rd*t);if(h.x<.0007*t){id=h.y;break;}t+=h.x*.92;if(t>24.)break;}
    if(k==0&&id>4.5&&id<5.5){vec3 p=ro+rd*t;vec2 e=vec2(1,-1)*.004;vec3 n=normalize(e.xyy*map(p+e.xyy).x+e.yyx*map(p+e.yyx).x+e.yxy*map(p+e.yxy).x+e.xxx*map(p+e.xxx).x);float fq=.04+.96*pow(1.-cl(dot(n,-rd)),5.);vec3 rf=refract(rd,n,p.y<.12?.76:.94);float bo=pow(1.-cl(dot(n,-rd)),3.);
      mu=mix(vec3(.93,.97,.96),vec3(.50,.57,.57),bo*.7);su=env(reflect(rd,n))*(fq*1.1+.03)+ggx(n,-rd,LS(),.12)*.9*sol(p)+vec3(.5,.55,.55)*ss(.016,.004,abs(p.y-.12))*.35;tt=t;ro=p+rf*.02;rd=rf;SG=true;}else break;}
  if(id>.5){vec3 p=ro+rd*t;c=luz(p,nor(p,.0014*t+.0006),-rd,mat(p,id),ro,id);}else{t=26.;c=mesa(ro,rd,t,id,fondo(rd));}
  c=c*mu+su;t=tt>0.?tt:t;
#else
  c=pinta(ro,rd,S==6?5.:26.,t,id);
#endif
#if S==6
  {float r=length(uo*vec2(1.,.98));float m=ss(.86,.835,r);float mu=ss(.022,.012,max(abs(uo.x*.78-(uo.y-.80)*.62)*.9,0.))*0.;c*=m;c*=1.-.35*ss(.35,.86,r);c=mix(vec3(dot(c,vec3(.3,.6,.1))),c,1.05);}
#endif
  O=vec4(max(c,0.),clamp((t-foc)/max(t,.1),-1.,1.)*.5+.5);}
