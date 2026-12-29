// Copied as they are from the approved mockup. Change the look there first.
export const CORNERS = 'attribute vec2 p; varying vec2 uv; void main(){ uv=p*.5+.5; gl_Position=vec4(p,0.,1.); }';
export const COMMON = `precision highp float; varying vec2 uv;
uniform sampler2D prev, spec, art, art2, cover, fan, soft; uniform float t, ph, bass, mid, treb, beat, age, hue, am, cut, since, fx, fx0, tr; uniform vec4 fa, fb, kn;
const float PI=3.14159265;
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
vec3 pal(float x){ return .5+.5*cos(6.28318*(x+vec3(0.,.33,.62))); }
float hash(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*noise(p); p=rot(.6)*p*2.03+7.; a*=.5; } return s; }
vec2 fit(vec2 p, vec4 f){ float a=1.7778; vec2 w=f.x<a?vec2(1.,f.x/a):vec2(a/f.x,1.); return .5+p/vec2(a,1.)*w+(1.-w)*.5*vec2(2.*f.y-1.,1.-2.*f.y); }
vec3 at(sampler2D m, vec2 s, float g){ s=1.-abs(mod(s,2.)-1.); return pow(texture2D(m,vec2(s.x,1.-s.y)).rgb,vec3(g)); }
vec3 picA(vec2 p){ return at(art,fit(p,fa),fa.z); }
vec3 picB(vec2 p){ return at(art2,fit(p,fb),fb.z); }
vec2 sq(vec2 s, vec4 f){ s=abs(mod(s,2.)-1.); vec2 w=f.x<1.?vec2(1.,f.x):vec2(1./f.x,1.); return .5+(s-.5)*w+(1.-w)*.5*vec2(2.*f.y-1.,1.-2.*f.y); }
vec3 pic(vec2 s){ return mix(at(art,sq(s,fa),fa.z),at(art2,sq(s,fb),fb.z),smoothstep(0.,1.,am)); }
float lum(vec3 c){ return dot(c,vec3(.3,.59,.11)); }
float fb3(vec2 p){ float s=0., a=.55; for(int i=0;i<3;i++){ s+=a*noise(p); p=rot(.6)*p*2.03+7.; a*=.5; } return s; }
vec2 flow(vec2 p){ return vec2(fb3(p*1.7+vec2(ph*.13,2.)),fb3(p*1.7+vec2(6.,-ph*.12)))-.47; }
vec2 P(){ return (uv-.5)*vec2(1.7778,1.); }
vec2 U(vec2 p){ return p/vec2(1.7778,1.)+.5; }
`;
/** Clip Mix gives each picture one of these. */
export const EFFECTS = [
`{ vec2 g=vec2(lum(S2(q+d.xy))-l,lum(S2(q+d.yx))-l); c=S2(q+g*.3*E+FL*.14*L); vec3 n=normalize(vec3(-g*2.5-FL*1.3,1.)); float s=pow(max(dot(n,normalize(vec3(.5*sin(ph*.3),.5,.8))),0.),26.); c=c*(.72+.55*n.z*(.6+.6*n.y))+s*(.14+.4*treb+.2*beat)*E*mix(vec3(1.),pal(hue),.4); }`,
`{ float o=length(fract(rot(.5)*p*64.)-.5); vec3 i=mix(pal(hue)*.07,pal(hue+.12)*1.15,smoothstep(-.12,.12,l*.82-o)); c=mix(c,i,clamp(.42*E,0.,.92)); }`,
`{ float o=(.007+.03*beat)*E, j=(hash(vec2(floor(p.y*16.),floor(ph*3.)))-.5)*.1*(beat+.15)*E; c=vec3(S2(q+vec2(o+j,0.)).r,S2(q+vec2(j,0.)).g,S2(q+vec2(j-o,0.)).b); c*=.9+.1*sin(p.y*620.); }`,
`{ c=S2(vec2(abs(q.x)-.32,q.y)); c=mix(c,c.brg,.35*E*smoothstep(.0,.6,abs(p.x))); }`,
`{ float g=length(vec2(lum(S2(q+d.xy))-l,lum(S2(q+d.yx))-l)); c=mix(c,c*.3+pal(hue+l*.5+p.y*.3)*min(g*9.,1.3),clamp(.45*E,0.,1.)); }`,
`{ vec3 o=texture2D(prev,U(p*(.972-.01*beat)+FL*.012)).rgb*.955; c=mix(c,max(c*.85,o),clamp(.42*E,0.,.9)); }`,
`{ float i=floor(p.y*8.+.3*FL.x), o=hash(vec2(i,cut)); q.x+=(o-.5)*.3*E*(exp(-since*1.4)+.12*bass); c=S2(q); if(o>.62) c=mix(c,lum(c)*pal(hue+o)*1.7,.45*E); }`,
`c=mix(c,pal(hue+l*.85)*(.2+l),clamp(.4*E,0.,.9));`];
export const withEffect = (b: string): string => `vec2 FL; vec3 S2(vec2 p){ return picA(p); }
void main(){ vec2 p=P(); FL=flow(p); float L=2.*kn.x, E=2.*kn.y; vec2 q=p*(.97-.03*beat)+FL*.07*L*(.4+bass); vec3 c=S2(q); float l=lum(c); vec2 d=vec2(.008,0.); ${b} gl_FragColor=vec4(clamp(c,0.,1.),1.); }`;
