// Copied as they are from the approved mockup. Change the look there first.
/** In the order of VISUALS. */
export const LOOKS = [
`void main(){ vec2 p=P(); float r=length(p); float a=atan(p.y,p.x)+ph*.13;
  float n=PI/5.; a=abs(mod(a,2.*n)-n);
  float zz=1.05-.2*bass-.16*beat; float rr=r*zz+.03*sin(r*22.-ph*3.)*(.3+mid);
  vec2 k=vec2(cos(a),sin(a))*rr; k=rot(ph*.09)*k;
  vec2 s=k*1.15+vec2(.5+.22*sin(ph*.11),.5+.22*cos(ph*.087));
  vec3 g=pic(s); float l=dot(g,vec3(.3,.59,.11));
  vec3 c=mix(g*g,pal(hue+l*.75+r*.35)*(.15+l),.62);
  float sp=texture2D(spec,vec2(clamp(r*.9,0.,.95),.5)).r;
  c*=.34+.75*sp+.28*beat+.2*bass;
  vec3 o=texture2D(prev,U(p*(.985-.02*beat))).rgb*.95;
  c=mix(c,max(c,o),.55); c*=1.08-.35*r;
  gl_FragColor=vec4(clamp(c,0.,1.),1.); }`,
`void main(){ vec2 p=P(); vec2 FL=flow(p); vec3 c=texture2D(cover,uv).rgb;
  if(am<1.){ float n=tr<1.?clamp((fb3(p*2.4+FL*2.)-.2)*1.8,0.,1.):tr<2.?hash(vec2(floor(p.y*9.),7.)):clamp(length(p),0.,1.);
    float w=tr<1.?.1:.02, a=am*(1.+2.*w)-w, m=smoothstep(a+w,a-w,n); c=mix(texture2D(fan,uv).rgb,c,m)+4.*m*(1.-m)*pal(hue+.4)*.18; }
  float g=fb3(p*vec2(3.,1.4)+FL*3.+vec2(fx,ph*.3)), th=.62-.1*bass; float v=smoothstep(th,th+.04,g)*step(.35,am); float rim=smoothstep(.045,0.,abs(g-th-.01));
  vec3 gh=am>=1.?picA(p*.8+FL*.1):c.gbr; gh=mix(gh,lum(gh)*pal(hue+.5)*1.6,.6); c=mix(c,gh,v*1.3*kn.y); c+=rim*(.06+.3*treb+.18*beat)*kn.y*2.*mix(vec3(1.),pal(hue+.5),.5);
  float l=lum(c); c=mix(c,pal(hue+l*.45)*l*1.6,clamp(kn.z*1.3-.4,0.,.9)); c*=1.1-.4*length(p); c/=1.+.25*l;
  gl_FragColor=vec4(clamp(c,0.,1.),1.); }`,
`void main(){ vec2 p=P(); vec2 z=p*1.5; vec2 q=vec2(fbm(z+vec2(ph*.1,3.)),fbm(z+vec2(7.,-ph*.12)))-.47;
  vec2 b=p*2.1+q*2.2+vec2(0.,ph*.14); float e=.03; float n0=fbm(b); vec2 gr=vec2(fbm(b+vec2(e,0.))-n0,fbm(b+vec2(0.,e))-n0)/e;
  float n=clamp((n0-.22)*1.9,0.,1.); float k=am*1.36-.18; float m=smoothstep(k+.16,k-.16,n); float edge=4.*m*(1.-m);
  float d=length(p)-age*1.2; vec2 rip=p/(length(p)+.001)*.035*exp(-d*d*60.)*exp(-age*2.);
  vec2 s=p*(.96-.05*bass)+(q*(.12+.28*bass+.09*beat)+gr*edge*.09)*2.*kn.x+rip*1.7; s.y+=edge*.4*kn.x*noise(vec2(p.x*14.,ph*.2));
  vec3 c=mix(picA(s),picB(s),m); float l=lum(c);
  c=mix(c,pal(hue+l*.45+q.x*.5)*l*1.55,.84*kn.z); c=c*c*(3.-2.*c)*1.08;
  vec3 nn=normalize(vec3(-gr*.55,1.)); vec3 ld=normalize(vec3(.45*sin(ph*.1),.6,.75)); float df=max(dot(nn,ld),0.);
  float sp=pow(max(dot(nn,normalize(ld+vec3(0.,0.,1.))),0.),48.);
  c*=.62+.5*df+.16*beat; c+=2.*kn.y*sp*(.16+.4*treb+.3*beat)*mix(vec3(1.),pal(hue+.5),.35); c+=edge*pal(hue+.6)*.22;
  c=mix(texture2D(prev,uv+gr*.0012).rgb,c,.6); c*=1.1-.4*length(p); c/=1.+.45*dot(c,vec3(.33));
  gl_FragColor=vec4(clamp(c,0.,1.),1.); }`,
`float R(float k){ return hash(vec2(cut*1.37+k,k*3.1+cut*.71)); }
void main(){ vec2 p=P(); float zoom=1.-.035*since-.05*beat;
  vec2 f=vec2(fbm(p*1.6+vec2(ph*.12,cut)),fbm(p*1.6+vec2(4.,-ph*.13)))-.47;
  f*=2.*kn.x; vec2 sa=(p-vec2(R(1.)-.5,R(2.)-.5)*.08)*(.84+.12*R(3.))*zoom+f*.09*(1.+2.*bass);
  vec2 sb=rot((R(4.)-.5)*.22)*p*(.8+.16*R(5.))*(2.-zoom)-f*.09*(1.+2.*mid);
  float md=floor(R(6.)*4.); float m;
  if(md<1.){ float w=5.+floor(R(7.)*7.); float i=floor(p.x*w); m=step(.5,hash(vec2(i,cut))); sb.y+=(hash(vec2(i,cut+3.))-.5)*.3+since*.05*(hash(vec2(i,9.))-.5); }
  else if(md<2.){ float w=4.+floor(R(7.)*8.); float y=p.y+.02*noise(vec2(p.x*22.,cut)); float i=floor(y*w); m=step(.52,hash(vec2(i,cut+1.))); sb.x+=(hash(vec2(i,cut+5.))-.5)*.4+.05*bass*sin(i*3.+ph*4.); }
  else if(md<3.){ m=.5+.35*sin(p.x*2.+p.y*3.+ph*.4+R(8.)*6.); }
  else { vec2 o=p-vec2(R(9.)-.5,(R(10.)-.5)*.3)*.7; float t0=length(o*vec2(1.,.8+.6*R(11.)))+.12*(fbm(p*7.+cut)-.5); m=smoothstep(.31+.05*beat,.3+.05*beat,t0); }
  float k=smoothstep(0.,1.,am); vec3 a=mix(picA(sa),picB(sa),k), b=mix(picB(sb),picA(sb),k);
  float la=smoothstep(.12,.82,lum(a)), lb=smoothstep(.1,.85,lum(b)); vec3 ink=pal(hue+R(12.)*.25); vec3 pap=mix(vec3(.95,.91,.86),pal(hue+.5),kn.z);
  vec3 ca=mix(ink*.05,mix(pap,a*1.25,.8-.8*kn.z),la)*.92; vec3 cb=mix(vec3(.02),ink*1.15+.12*lb,lb); cb=mix(cb,b*1.2,.6-.6*kn.z);
  vec3 c=mix(ca,cb,m); if(md>=2.&&md<3.) c=1.-(1.-ca*.8)*(1.-cb*.75);
  float g=fbm(p*vec2(3.2,1.5)+f*3.+vec2(0.,ph*.3)); float w=smoothstep(.6-.1*bass,.63-.1*bass,g); float rim=smoothstep(.05,0.,abs(g-.61+.1*bass));
  c=mix(c,c.gbr*vec3(.35,.3,.38)+ink*.05,w*1.2*kn.y); c+=rim*(.1+.35*treb+.2*beat)*mix(vec3(1.),ink,.5);
  c+=(hash(uv*731.+fract(t)*17.)-.5)*.09; c=mix(texture2D(prev,U(p*.997)).rgb,c,.62); c*=1.12-.4*length(p); c=pow(max(c,0.),vec3(.88))*1.18; c/=1.+.3*dot(c,vec3(.33));
  gl_FragColor=vec4(clamp(c,0.,1.),1.); }`,
`void main(){ vec2 p=P(); float r=length(p)+1e-4; float d=r-age*1.3;
  p+=p/r*.11*exp(-d*d*70.)*exp(-age*2.2);
  vec2 z=p*(2.3-.5*bass);
  vec2 q=vec2(fbm(z+vec2(ph*.22,0.)),fbm(z+vec2(5.2,1.3-ph*.18)));
  vec2 w=vec2(fbm(z+(2.2+2.2*bass)*q+vec2(1.7,9.2)+ph*.12),fbm(z+(2.2+1.6*mid)*q+vec2(8.3,2.8)-ph*.1));
  float f=fbm(z+3.*w);
  vec3 c=mix(vec3(.015,.02,.05),pal(hue+.1+q.x*.35),smoothstep(.25,.85,f));
  c=mix(c,pal(hue+.5+w.y*.4),smoothstep(.45,.8,w.x)*.75);
  float vein=smoothstep(.05,0.,abs(f-.52)); c+=vein*pal(hue+.8)*(.12+.65*treb+.35*beat);
  c*=.42+.6*bass+.18*beat; c*=1.15-.7*r;
  c=mix(texture2D(prev,uv).rgb,c,.55);
  gl_FragColor=vec4(clamp(c,0.,1.),1.); }`,
`void main(){ vec2 p=P(); float r0=length(p); vec2 z=rot(ph*.07)*p*(1.25-.16*bass-.12*beat);
  vec2 k=vec2(.62+.13*sin(ph*.13),.42+.11*cos(ph*.17)); float trap=9., ring=9., sc=1.;
  for(int i=0;i<3;i++){ z=abs(z); if(z.y>z.x)z=z.yx; z-=k; z=rot(.52+.22*sin(ph*.09)+.05*mid)*z; float d=clamp(dot(z,z),.42,1.); z/=d; sc/=d;
    trap=min(trap,abs(z.x*z.y)); ring=min(ring,abs(length(z)-.72)); }
  vec3 g=pic(z*.42+vec2(.5+.2*sin(ph*.08),.5+.2*cos(ph*.1))); float l=dot(g,vec3(.3,.59,.11));
  float sp=texture2D(spec,vec2(clamp(r0*.9,0.,.95),.5)).r;
  vec3 c=mix(g*g*1.5,pal(hue+l*.6+r0*.3+ring*.25)*(.2+1.15*l),.55);
  c*=.5+.75*sp+.3*beat+.22*bass;
  c+=pal(hue+.5+trap)*exp(-trap*34.)*(.1+.55*treb+.3*beat);
  c+=pal(hue+.2)*exp(-ring*30.)*(.06+.4*mid);
  c*=1./(1.+log2(max(sc,1.))*.045);
  vec3 o=texture2D(prev,U(rot(.004)*p*(.985-.022*beat))).rgb*.94;
  c=mix(c,max(c,o),.5); c*=1.08-.38*r0;
  gl_FragColor=vec4(clamp(c,0.,1.),1.); }`,
`void main(){ vec2 p=P(); float x=abs(p.x)/.86; float n=floor(x*30.); float f=fract(x*30.);
  float s=texture2D(spec,vec2((n+.5)/32.,.5)).r; float ht=.012+.36*s*s+.02*beat; float y=p.y+.12;
  float bar=step(.16,f)*step(f,.84)*step(x,1.); float seg=step(.22,fract(abs(y)*42.));
  vec3 col=pal(hue+n*.018+abs(y)*.6);
  vec3 c=max(texture2D(prev,U(p*(.992-.012*beat)+vec2(0.,-.0015))).rgb*.9-.003,0.)*.8;
  c+=texture2D(soft,vec2(uv.x,1.-uv.y)).rgb*.02;
  if(y>0.) c=mix(c,col*(.75+.5*y/ht),bar*seg*step(y,ht)); else c=mix(c,col*.28*exp(y*9.),bar*seg*step(-y,ht*.6));
  c+=col*bar*exp(-abs(y-ht-.008)*320.)*.8;
  gl_FragColor=vec4(clamp(c,0.,1.),1.); }`,
`void main(){ vec2 q=(uv-.5)*(.9-.012*bass-.016*beat)+.5+.035*vec2(sin(t*.05),cos(t*.041)); vec3 c=texture2D(fan,vec2(q.x,1.-q.y)).rgb;
  c*=.94+.1*beat; c*=1.08-.45*length(uv-.5); gl_FragColor=vec4(clamp(c,0.,1.),1.); }`,
`void main(){ vec2 p=P(); vec2 q=(uv-.5)*(.8-.03*bass)+.5; vec3 c=texture2D(soft,vec2(q.x,1.-q.y)).rgb*(.38+.12*bass);
  float h=.335+.006*bass+.006*beat; vec2 d=abs(p)-h; float o=max(d.x,d.y); c*=1.-.5*exp(-max(o,0.)*22.);
  vec2 k=p/h*.5+.5; vec3 a=texture2D(cover,vec2(k.x,1.-k.y)).rgb; c=mix(c,a,smoothstep(.0015,-.0015,o)); gl_FragColor=vec4(clamp(c,0.,1.),1.); }`,
`void main(){ vec2 p=P(); vec2 q=(uv-.5)*.8+.5; vec3 c=texture2D(soft,vec2(q.x,1.-q.y)).rgb*(.34+.1*bass);
  float r=length(p), R=.43; c*=1.-.55*exp(-max(r-R,0.)*16.); float a=atan(p.y,p.x);
  float g=.5+.5*sin(r*900.); float band=smoothstep(.0,.004,abs(fract(r*13.)-.5)*.07);
  float sh=pow(abs(cos(a-.7)),14.)+.6*pow(abs(cos(a+.95)),22.);
  vec3 v=vec3(.022)+.018*g*band+sh*(.1+.05*g)*(1.+.5*treb)*mix(vec3(1.),texture2D(soft,vec2(.5)).rgb*1.4,.5);
  vec2 k=rot(-t*3.49)*p/.155*.5; vec3 l=texture2D(cover,vec2(k.x+.5,.5-k.y)).rgb; v=mix(v,l,smoothstep(.156,.154,r)*step(abs(k.x),.5)*step(abs(k.y),.5));
  v=mix(v,vec3(.02),smoothstep(.012,.0105,r)); v+=.12*smoothstep(.003,0.,abs(r-R+.004))*sh;
  c=mix(c,v,smoothstep(R+.0015,R-.0015,r));
  vec2 A=vec2(.62,.36), B=vec2(.345+.012*sin(t*.07),-.09); vec2 pa=p-A, ba=B-A; float hh=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); float ad=length(pa-ba*hh);
  c=mix(c,vec3(.78,.78,.8)*(.7+.3*smoothstep(.006,0.,ad)),smoothstep(.0075,.006,ad)); c=mix(c,vec3(.32),smoothstep(.036,.034,length(pa))); c=mix(c,vec3(.6),smoothstep(.02,.0185,length(p-B)));
  gl_FragColor=vec4(clamp(c,0.,1.),1.); }`];
