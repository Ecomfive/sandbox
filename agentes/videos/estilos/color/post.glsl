precision highp float;uniform sampler2D A;uniform vec2 R;uniform float T,DOF,ZOOM,SEED;out vec4 O;
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){vec2 u=gl_FragCoord.xy/R;vec4 c0=texture(A,u);float asp=R.y/R.x;vec3 s=c0.rgb;float w=1.;float r0=abs(c0.a*2.-1.);
 float gi=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))))*6.283;for(int i=1;i<96;i++){float f=float(i);float r=sqrt(f/96.);float a=f*2.39996+gi;vec2 o=vec2(cos(a),sin(a)/asp)*r*DOF;vec4 k=textureLod(A,u+o,0.);float co=abs(k.a*2.-1.);float m=smoothstep(r-.12,r+.02,min(co,(k.a<c0.a)?co:max(r0,.0))*3.2);s+=min(k.rgb,vec3(1.7))*m;w+=m;}
 s/=w;if(ZOOM>.001){vec3 z=s;for(int i=1;i<20;i++)z+=texture(A,mix(u,vec2(.5),ZOOM*float(i)/20.)).rgb;s=z/20.;}
 vec3 b=vec3(0);for(int k=3;k<7;k++)for(int i=0;i<8;i++){float a=float(i)*.785+gi*.125;float e=exp2(float(k))*.7;b+=max(textureLod(A,u+vec2(cos(a),sin(a))*e/R,float(k)).rgb-.85,0.)/32.;}s+=min(b,vec3(1.2))*.42;
 s=aces(s*.60);s=pow(s,vec3(1./2.2));s=mix(vec3(dot(s,vec3(.3,.6,.1))),s,1.2);s*=1.-.34*pow(length((u-.5)*vec2(1.,1.12))*1.35,2.6);
 s+=(fract(sin(dot(gl_FragCoord.xy+SEED*7.,vec2(12.9898,78.233)))*43758.5)-.5)*.022;O=vec4(s,1.);}
