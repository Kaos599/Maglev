// A side-on tracking shot. The train is the site's original mark.
(() => {
  const canvas = document.querySelector('#speed-scene');
  if (!canvas || !window.IntersectionObserver) return;
  const ctx = canvas.getContext('2d', { alpha:false });
  if (!ctx) return;
  const button = document.querySelector('#speed-motion');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const train = new Image();
  const W = canvas.width, H = canvas.height, rail = 210;
  const period = 8000;
  const wrap = n => ((n % W) + W) % W;
  const rect = (c,x,y,w,h,color) => {
    c.fillStyle = color;
    c.fillRect(Math.round(x),Math.round(y),Math.round(w),Math.round(h));
  };

  /** Seed the scenery once so the skyline is stable between frames. */
  function random(seed) {
    return () => ((seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 4294967296);
  }

  /** Draw each depth plane once, then wrap it at the camera speed for that plane. */
  function layer(paint) {
    const surface = document.createElement('canvas');
    surface.width = W;
    surface.height = H;
    paint(surface.getContext('2d'), random(156 + layers.length));
    layers.push(surface);
  }

  const layers = [];
  layer((c,r) => {
    const sky = c.createLinearGradient(0,0,0,rail);
    for (const [stop,color] of [[0,'#05070a'],[.27,'#081427'],[.64,'#103655'],[.84,'#156c81'],[1,'#05131f']])
      sky.addColorStop(stop,color);
    rect(c,0,0,W,H,sky);
    for(let i=0;i<145;i++) rect(c,W*r(),r()*148,1,1,'rgba(190,244,255,'+r()*.68+')');
    for(let i=0;i<54;i++) {
      const x=W*r(), y=38+r()*95;
      rect(c,x,y,5+r()*58,1+r()*2,'#02101f45');
      rect(c,x+10,y+3,5+r()*26,1,'#9dddff14');
    }
  });
  for(let depth=0; depth<2; depth++) layer((c,r) => {
    for(let x=0; x<W;) {
      const width = 6+Math.floor(r()*16);
      const h = Math.floor(15+r()*42+(1-depth)*29);
      const y = rail-h, ink = depth ? '#061421' : '#0a253c';
      rect(c,x,y,width,h,ink);
      rect(c,x,y,1,h,'#1784a246');
      if(r()<.42) {
        rect(c,x+2,y-4,width-5,4,ink);
        rect(c,x+3,y-14,1,14,ink);
        rect(c,x+3,y-14,1,1,'#ff9273');
      }
      for(let a=2; a<width-2; a+=4) for(let b=3; b<h; b+=4)
        if(r()<.45) rect(c,x+a,y+b,2,1,r()<.09 ? '#dda868' : depth ? '#236178' : '#19849b');
      x+=width+Math.floor(r()*3);
    }
  });
  layer((c,r) => {
    rect(c,0,rail,W,H-rail,'#040910');
    for(let x=0;x<W;x+=32) {
      rect(c,x,rail+9,28,1,'#17435b');
      rect(c,x,rail+15,2,21,'#113043');
      rect(c,x+2,rail+17,7,2,r()<.5?'#65dfe3':'#0f6578');
    }
    rect(c,0,rail,W,2,'#9dfcff');
    rect(c,0,rail+3,W,1,'#008aab');
    rect(c,0,rail+12,W,2,'#0b2e45');
    rect(c,0,rail+38,W,5,'#092030');
  });

  // Integral of cubic smoothstep. Moving the city by distance avoids a jump
  // when the speed changes. One complete loop advances whole skyline tiles.
  function rampArea(t, start, end) {
    const span = end - start;
    const u = Math.min(1, Math.max(0, (t - start) / span));
    return span * u ** 3 * (1 - u / 2) + Math.max(0, t - end);
  }

  /** Roll out, accelerate over two seconds, hold for 4.2 s, then coast. */
  function motion(ms) {
    const t = ms / 1000;
    const ramp = (a,b) => {
      const u = Math.min(1, Math.max(0, (t-a)/(b-a)));
      return u*u*(3-2*u);
    };
    const thrust = ramp(.5,2.5) - ramp(6.7,8);
    const travel = .06*t + rampArea(t,.5,2.5) - rampArea(t,6.7,8);
    return { thrust, distance:travel/(.06*8+5.85) };
  }

  /** Split a channel into shorter jagged segments. Return strokes start at the
   * same contact and smaller forks grow backwards into the slipstream. */
  function discharge(x,y,length,rise,seed,power) {
    const r = random(seed);
    const bolt = new Path2D();
    const forks = new Path2D();
    bolt.moveTo(x,y);
    for(let j=1;j<=22;j++) {
      const u=j/22;
      const a=x-u*length;
      const b=y-u*rise+(r()-.5)*Math.min(j*5,25);
      bolt.lineTo(a,b);
      if(j%5===2) {
        forks.moveTo(a,b);
        const slope=8+r()*16;
        for(let k=1;k<=6;k++) forks.lineTo(a-7*k,b-slope*k/6+8*(r()-.5));
      }
    }
    ctx.save();
    ctx.globalCompositeOperation='lighter';
    ctx.globalAlpha=power;
    ctx.lineJoin='round';
    for(const [width,color] of [[11,'#009aff28'],[4,'#00c9ff88'],[1.35,'#e6ffff']]) {
      ctx.lineWidth=width;
      ctx.strokeStyle=color;
      ctx.stroke(bolt);
    }
    ctx.lineWidth=.8;
    ctx.strokeStyle='#63eeff';
    ctx.stroke(forks);
    ctx.restore();
  }

  /** The hot trail stays on the rail. Sparks fly up, slow and fall back. */
  function wake(x,t,thrust) {
    if(thrust===0) return;
    ctx.save();
    ctx.globalAlpha=thrust;
    const end=x+158, length=90+thrust*285;
    const heat=ctx.createLinearGradient(end-length,rail,end,rail);
    for(const [stop,color] of [[0,'#ff410000'],[.45,'#ff5319'],[.75,'#ffc552'],[1,'#fcfff0']])
      heat.addColorStop(stop,color);
    rect(ctx,end-length,rail-2,length,4,heat);
    ctx.globalAlpha=.25*thrust;
    rect(ctx,end-length,rail-6,length,13,heat);
    ctx.globalAlpha=thrust;
    const r=random(997);
    for(let i=0;i<92;i++) {
      const phase=(t*(12+i%11)+r())%1;
      const height=(4+65*r()**2)*thrust;
      const run=(85+r()*208)*thrust;
      const a=x+(i%3 ? 59 : 146)-phase*run;
      const b=rail-3-4*height*phase*(1-phase);
      const trail=.018+.04*r();
      ctx.strokeStyle=phase<.22 ? '#fffcc7' : phase<.54 ? '#ffbb47' : '#ff692b';
      ctx.globalAlpha=thrust*(1-phase**2);
      ctx.lineWidth=1+r();
      ctx.beginPath();
      ctx.moveTo(a,b);
      ctx.lineTo(a+trail*run,b+trail*4*height*(1-2*phase));
      ctx.stroke();
    }
    ctx.restore();
  }

  function plane(index,offset,blur=0) {
    const x=-Math.floor(wrap(offset));
    ctx.drawImage(layers[index],x,0);
    ctx.drawImage(layers[index],x+W,0);
    if(blur>1) {
      ctx.globalAlpha=.24;
      const ghost=-Math.floor(wrap(offset-blur));
      ctx.drawImage(layers[index],ghost,0);
      ctx.drawImage(layers[index],ghost+W,0);
      ctx.globalAlpha=1;
    }
  }

  /** The camera tracks the nose. The rear contacts energize the rail. */
  function draw(ms) {
    const t=ms/period, wave=2*Math.PI*t;
    const {distance,thrust}=motion(ms);
    const x=Math.round(146+92*thrust+8*Math.sin(3*wave));
    const y=134+Math.round(Math.sin(wave*5));
    const travel=distance*W;
    ctx.imageSmoothingEnabled=false;
    plane(0,0);
    plane(1,travel*5,thrust*2);
    plane(2,travel*11,thrust*5);
    plane(3,travel*19);
    ctx.globalAlpha=.13+thrust*.85;
    for(let i=0;i<37;i++) {
      const px=wrap(i*117-travel*(8+i%11));
      rect(ctx,px,69+i*37%152,3+thrust*(13+i*13%71),1,i%3 ? '#79faff58' : '#bbff9f66');
    }
    ctx.globalAlpha=1;
    const tail=14+thrust*234;
    const beam=ctx.createLinearGradient(x-tail,0,x+68,0);
    beam.addColorStop(0,'#00e5ff00');
    beam.addColorStop(1,'#37fcff');
    for(const dy of [8,23,44,54,66]) rect(ctx,x-tail,y+dy,tail+49,2,beam);
    const glow=ctx.createRadialGradient(x+98,rail,1,x+98,rail,118);
    glow.addColorStop(0,'#00edff77');
    glow.addColorStop(1,'#00edff00');
    rect(ctx,x-30,rail-120,252,190,glow);
    wake(x,t,thrust);
    if(thrust>.05) {
      // Stagger the return strokes so the contacts never flash in unison.
      for(const [offset,level,reach,lift,cycles] of [[54,rail-4,205,88,18],[152,rail-5,181,27,25],[52,y+8,188,42,14]]) {
        const age=(t*cycles+reach/17)%1;
        const charge=thrust*(.47+.53*Math.sin(Math.PI*age));
        discharge(x+offset,level,reach*thrust*(.55+.55*age),lift*thrust*(.5+age),
          Math.floor(t*cycles+reach/17)+reach,charge);
      }
    }
    ctx.drawImage(train,x,y,182,75);
    const nose=ctx.createLinearGradient(x+176,0,x+255,0);
    nose.addColorStop(0,'#d3ffec');
    nose.addColorStop(1,'#00faff00');
    rect(ctx,x+176,y+54,79,1,nose);
    for(const dx of [56,146]) {
      const flare=ctx.createRadialGradient(x+dx,rail-3,0,x+dx,rail-3,19);
      flare.addColorStop(0,'#fffefa');
      flare.addColorStop(.17,'#a2ffffce');
      flare.addColorStop(1,'#00ccff00');
      ctx.globalAlpha=thrust;
      rect(ctx,x+dx-20,rail-23,40,40,flare);
    }
    ctx.globalAlpha=1;
    for(let i=0;i<3;i++) {
      const px=wrap(190*i-travel*24);
      rect(ctx,px,rail+22,13,56,'#05070a');
      rect(ctx,px,rail+22,30,2,'#237088');
    }
  }

  let visible=false, paused=false, frame=0, last=0, elapsed=0;
  function tick(now) {
    if(now-last>=32) {
      elapsed=(elapsed+Math.min(80,now-last))%period;
      draw(elapsed);
      last=now;
    }
    frame=requestAnimationFrame(tick);
  }
  /** Stop all frame requests outside the viewport, in a hidden tab or on pause. */
  function sync() {
    cancelAnimationFrame(frame);
    canvas.hidden=reduced.matches;
    canvas.previousElementSibling.style.visibility = reduced.matches ? 'visible' : 'hidden';
    button.hidden=reduced.matches;
    button.classList.toggle('paused',paused);
    button.setAttribute('aria-label',paused ? 'Play animation' : 'Pause animation');
    if(visible && !document.hidden && !paused && !reduced.matches) {
      last=performance.now();
      frame=requestAnimationFrame(tick);
    }
  }
  train.onload=() => {
    draw(elapsed);
    new IntersectionObserver(([entry]) => {
      visible=entry.isIntersecting;
      sync();
    }).observe(canvas.parentElement);
    reduced.addEventListener('change',sync);
    document.addEventListener('visibilitychange',sync);
    button.addEventListener('click',() => { paused=!paused; sync(); });
    sync();
  };
  train.src='/maglev/assets/mark.svg';
})();
