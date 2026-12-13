// Procedurally drawn material samples. All textures are local vector shapes.
let asset=0
function scene(kind,color,hero=false){
 const id='v'+(++asset)+'-', ref=k=>'url(#'+id+k+')'
 let defs='',g=''
 const metal=['#8a9aab','#f0f5fb','#b4c4d2','#6b8293','#c0cdda','#eef4fb','#8594a2']
 const dark=['#16232d','#445664','#203443','#091421','#354955','#4e5e6c','#1d2a33']
 const turquoise=['#067f84','#94fff1','#27d7ca','#029e9e','#6af4e1','#b3fff9','#09b2ae']
 const gold=['#ab6029','#ffcb8c','#d39056','#a4592d','#f3b474','#ffdfa4','#ce8152']
 const glass=['#689aa6','#f7ffff','#c6e6f2','#77bbcf','#c2f3fe','#fcffff','#86bdd3']
 const blue=['#17407b','#719eff','#3969e6','#1b4491','#6083de','#94b6ff','#315bb4']
 const colors=[turquoise,metal,dark,gold,glass,blue]
 const palette=colors[color]
 function grad(k,arr,vertical=false){
  defs+='<linearGradient id="'+id+k+'" x1="0" x2="'+(vertical?0:1)+'" y1="0" y2="'+(vertical?1:0)+'">'+arr.map((v,i)=>'<stop offset="'+i/(arr.length-1)+'" stop-color="'+v+'"/>').join('')+'</linearGradient>'
  return ref(k)
 }
 function path(d,c,a=''){return '<path d="'+d+'" fill="'+c+'" '+a+'/>'}
 function ellipse(x,y,rx,ry,c,a=''){return '<ellipse cx="'+x+'" cy="'+y+'" rx="'+rx+'" ry="'+ry+'" fill="'+c+'" '+a+'/>'}
 function curve(d,c,w,alpha=1){return path(d,'none','stroke="'+c+'" stroke-width="'+w+'" opacity="'+alpha+'"')}
 function group(t,html,a=''){return '<g transform="'+t+'" '+a+'>'+html+'</g>'}
 const soft=grad('soft',['#ffffff','#bacbd2','#e0eff9','#99b0ba'])
 const high=grad('high',palette,true)
 const side=grad('side',palette)
 const inside=grad('inside',[palette[3],palette[0],palette[4]],true)
 const top=grad('fac',[palette[1],palette[5],palette[4],palette[2]])
 defs+='<filter id="'+id+'shadow" x="-60%" y="-160%" width="220%" height="420%"><feGaussianBlur stdDeviation="6"/></filter><pattern id="'+id+'carbon" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(25)"><path fill="#192734" d="M0 0h7v7H0z"/><path fill="#384753" d="M0 0h4v3H0zM4 3h3v4H4z"/><path stroke="#71808a" stroke-opacity=".35" stroke-width=".6" d="M0 0h4M4 3h3"/></pattern>'
 function plate(x,y,w,face,edge,outline,mat,h=17){
  const upper='M-141 -4 L-23 -60 Q-16 -63 -8 -61 L140 -11 Q152 -7 143 -2 L26 56 Q17 60 8 57 L-140 5 Q-151 1 -141 -4Z'
  let r=path('M-146 0v'+h+' q0 4 6 6L8 '+(58+h)+'q10 3 18 -1l117 -58q5 -2 5 -7v-'+h+'Z',edge)
  r+=path(upper,face,'stroke="'+outline+'" stroke-width="1.5"')
  if(mat==='carbon')r+=path(upper,ref('carbon'),'opacity=".87"')
  if(mat==='glass'){
   r+=curve('M-142 3L10 57Q18 60 26 56L144 -2','#eeffff',2,.92)
   r+=curve('M-137 17L10 69Q18 72 26 68L144 10','#c9feff',1.4,.75)
   r+=path('M-93 -26L30 53L62 38L-68 -38Z M-60 -42L70 34L79 29L-51 -46Z M8 -55L122 7L135 2L50 -41Z','#fff','opacity=".18"')
  }
  if(mat==='metal'){
   for(let i=0;i<6;i++)for(let j=0;j<5;j++){
    const a=-100+22*i+20*j,b=-2+7.6*i-9.6*j
    r+=ellipse(a,b,6.9,3.15,'#edf6ff')+ellipse(a,b-.7,6.7,3.1,'#293e51')+ellipse(a,b+.4,5.6,1.8,'#15283a')
   }
  }
  r+=curve('M17 59v'+(h-2),outline,1.5,.6)
  return group('translate('+x+' '+y+') scale('+w+')',r)
 }
 if(hero){
  defs+='<pattern id="'+id+'mesh" width="80" height="40" patternUnits="userSpaceOnUse"><path d="M0 0L80 40M0 40L80 0" fill="none" stroke="#a8eeff" stroke-opacity=".12" stroke-width=".8"/></pattern><linearGradient id="'+id+'veil"><stop stop-color="white" stop-opacity="0"/><stop offset=".55" stop-color="white"/></linearGradient><mask id="'+id+'mask"><rect width="620" height="310" fill="'+ref('veil')+'"/></mask>'
  g+='<rect width="620" height="310" mask="url(#'+id+'mask)" fill="'+ref('mesh')+'"/>'
  g+=ellipse(332,246,152,37,'#020d18','opacity=".54" filter="'+ref('shadow')+'"')
  g+=path('M165 115v110L337 291 506 214V96M165 224l159 -80 182 70','none','stroke="#8fc4d6" stroke-dasharray="3 5" opacity=".7"')
  g+=plate(335,190,1.09,grad('c1',dark),grad('c2',dark.slice(2)),'#637d89','carbon',18)
  g+=plate(335,136,1.09,grad('m1',['#728ba4','#dae5f4','#b5c7d1','#f2f9ff']),grad('m2',metal),'#e5f4ff','metal',16)
  g+=group('',plate(335,81,1.09,grad('a1',['#00a397','#5eeddf','#1cbbbf','#8effef']),grad('a2',turquoise),'#a8fffa','glass',16),'opacity=".91"')
  for(const [x,y,tx,ty,label] of [[404,70,510,36,'PC'],[467,143,534,120,'AL'],[431,220,500,257,'CF']]){
   g+=curve('M'+x+' '+y+'L'+(tx-20)+' '+ty+'h16','#abe8ea',1.1,.7)+ellipse(x,y,3,3,'white')+'<text x="'+tx+'" y="'+(ty+4)+'" fill="#c7f1f2" font-family="monospace" font-size="13" letter-spacing="2">'+label+'</text>'
  }
  for(const [x,y] of [[125,51],[185,252],[565,65],[540,221],[90,156]])g+=curve('M'+x+' '+y+'h10m-5 -5v10','#a4e1dd',1,.8)
 }else{
  g+=ellipse(150,128,93,11,'#29495d','opacity=".24" filter="'+ref('shadow')+'"')
  if(kind==='sheets'){
   for(let j=2;j>=0;j--)g+=plate(150+3*j,60+j*17,.76,color===2?ref('carbon'):top,side,palette[1],color===2?'carbon':color===1?'metal':'glass',15)
  }else if(kind==='rings'){
   for(const [x,y,rx,ry,tilt] of [[135,104,76,26,0],[135,84,76,26,0],[129,63,76,26,0],[203,87,42,48,28]]){
    const ring=(c,w,o=1,dy=0)=>ellipse(0,dy,rx,ry,'none','stroke="'+c+'" stroke-width="'+w+'" opacity="'+o+'"')
    g+=group('translate('+x+' '+y+')rotate('+tilt+')',ring(palette[3],17,1,3)+ring(side,16)+ring(palette[5],3,.45,-4)+ring(palette[1],1,.6,-6))
   }
  }else if(kind==='bars'){
   for(const [x,y] of [[75,97],[122,114],[169,131],[98,66],[145,83],[121,36]]){
    const R=20
    let tube=path('M0 -20H93a14 20 0 0 1 0 40H0Z',high)+curve('M0 -13H101','#fff',1,.35)
    tube+=ellipse(0,0,14,R,top,'stroke="'+palette[1]+'" stroke-width="1.3"')
    if(color===1||color===3||color===4)tube+=ellipse(0,0,10,15,inside)+ellipse(1,0,9,14,'#0d2231','opacity=".38"')
    g+=group('translate('+(x+90)+' '+(y-22)+')rotate(157)',tube)
   }
  }else if(kind==='roll'){
   for(let j=0;j<3;j++){
    let r=path('M-57 0v16a57 21 0 0 0 114 0V0Z',side)+ellipse(0,0,57,22,top,'stroke="'+palette[1]+'"')+ellipse(0,0,27,11,inside)
    for(let n=29;n<57;n+=3)r+=ellipse(0,0,n,n*.385,'none','stroke="'+palette[3]+'" opacity=".31"')
    g+=group('translate('+(j===2?192:110)+' '+(j===2?103:98-j*24)+')',r)
   }
  }else{
   let seed=13;function rnd(){seed=(seed*16807)%2147483647;return seed/2147483647}
   const dots=[]
   for(let i=0;i<165;i++){
    const a=rnd()*6.28,r=Math.sqrt(rnd()),x=Math.cos(a)*r*103,y=Math.sin(a)*r*36
    const z=(1-r*r)*53*rnd()
    dots.push([150+x,97+y-z,y+z*.6])
   }
   for(const [x,y]of dots.sort((a,b)=>a[2]-b[2])){
    const chip=path('M-7 -6L4 -6a4 6 0 0 1 0 12H-7Z',high)+ellipse(-7,0,4.8,6,top)+ellipse(-7,-2,2.3,1.2,'white','opacity=".42"')
    g+=group('translate('+x.toFixed(1)+' '+y.toFixed(1)+')rotate('+Math.floor(180*rnd())+') scale('+(rnd()*.35+.78).toFixed(2)+')',chip+'','opacity=".98"')
   }
  }
 }
 return '<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+(hero?'600 300':'300 160')+'"><defs>'+defs+'</defs>'+g+'</svg>'
}
