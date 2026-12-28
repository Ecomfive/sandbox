// Tinta: borde por cambio de pieza, de profundidad o de cara; el trazo tiembla un poco, como dibujado a mano.
precision highp float; uniform sampler2D C,G; uniform vec2 R; uniform float SS,PASO,LATE; out vec4 o;
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y);}
void main(){vec3 s=vec3(0);vec2 px=1./R;
 for(int a=0;a<4;a++){vec2 q=(gl_FragCoord.xy+vec2(float(a&1)-.5,float(a>>1)-.5)*.5)*SS;vec2 uv=q*px;
  vec2 k=gl_FragCoord.xy/1920.*PASO;vec2 tw=(vec2(ns(k*70.+LATE*13.),ns(k*70.+40.+LATE*7.))-.5)*2.6*SS;vec2 g=uv+tw*px;
  vec4 c0=texture(G,g);float id=floor(c0.w/1000.),z=mod(c0.w,1000.);float e=0.;float gr=(1.15+1.1*ns(k*26.))*SS*min(1.,1.9);gr*=clamp(7.5/z,.55,1.5);
  for(int i=0;i<8;i++){float t=float(i)*.785398;vec2 d=vec2(cos(t),sin(t))*gr*px;vec4 b=texture(G,g+d);float ib=floor(b.w/1000.),zb=mod(b.w,1000.);
   if(ib!=id&&!(id==6.&&ib==7.||id==7.&&ib==6.&&false))e=1.;if(abs(zb-z)>.16+.02*z&&id>2.5)e=1.;if(dot(b.xyz*2.-1.,c0.xyz*2.-1.)<.55&&id>2.5)e=1.;}
  vec3 c=texture(C,uv).rgb;s+=mix(c,vec3(.085,.075,.10),e);}
 s/=4.;s*=.985+.03*h2(floor(gl_FragCoord.xy)+3.);o=vec4(s,1);}
