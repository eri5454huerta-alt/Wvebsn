const menu=document.getElementById('menu');
const arsenal=document.getElementById('arsenal');
const game=document.getElementById('game');
const renderHost=document.getElementById('renderHost');

const botCount=document.getElementById('botCount');
const quality=document.getElementById('quality');
const blueScoreEl=document.getElementById('blueScore');
const redScoreEl=document.getElementById('redScore');
const statusEl=document.getElementById('status');

let scene,camera,renderer,clock,raycaster;
let running=false,animId=0;
let bots=[],obstacles=[],trees=[],casings=[];
let blueScore=0,redScore=0;
let weapon=null,muzzleFlash=null,recoil=0;
let isAiming=false;
let aimBlend=0;
let reloadAnim=0;
let reloadPhase=0;
let magMesh=null;

const keys={};
const joystickMove={x:0,y:0};
let yaw=0,pitch=0;
let touchingLook=false,lastTouchX=0,lastTouchY=0;

const player={
  hp:100,
  ammo:30,
  reload:0,
  shootCd:0,
  team:'blue',
  speed:7.8
};

document.getElementById('arsenalBtn').onclick=()=>{
  menu.classList.add('hidden');
  arsenal.classList.remove('hidden');
};

document.getElementById('backBtn').onclick=()=>{
  arsenal.classList.add('hidden');
  menu.classList.remove('hidden');
};

document.getElementById('playBtn').onclick=()=>{
  startGame(parseInt(botCount.value,10));
};

function startGame(n){
  if(typeof THREE==='undefined'){
    alert('No se pudo cargar el motor 3D. Revisa la conexión a internet.');
    return;
  }

  menu.classList.add('hidden');
  arsenal.classList.add('hidden');
  game.classList.remove('hidden');

  stopRendererOnly();

  running=true;
  blueScore=0;
  redScore=0;
  bots=[];
  obstacles=[];
  trees=[];
  casings=[];
  yaw=0;
  pitch=0;
  recoil=0;
  Object.assign(player,{hp:100,ammo:30,reload:0,shootCd:0});

  initThree();
  buildMap();
  buildWeapon();
  spawnBots(n);

  clock=new THREE.Clock();
  animate();
}

function initThree(){
  scene=new THREE.Scene();
  scene.background=new THREE.Color(0x8db7d2);
  scene.fog=new THREE.Fog(0x8db7d2,45,105);

  camera=new THREE.PerspectiveCamera(72,innerWidth/innerHeight,0.08,170);
  camera.position.set(-28,terrainHeight(-28,0)+1.7,0);
  scene.add(camera);

  renderer=new THREE.WebGLRenderer({
    antialias:quality.value==='medium',
    powerPreference:'high-performance'
  });

  renderer.setSize(innerWidth,innerHeight,false);
  renderer.setPixelRatio(quality.value==='low'?1:Math.min(devicePixelRatio,1.5));
  renderer.outputEncoding=THREE.sRGBEncoding;

  renderHost.innerHTML='';
  renderHost.appendChild(renderer.domElement);

  scene.add(new THREE.HemisphereLight(0xffffff,0x425139,1.65));

  const sun=new THREE.DirectionalLight(0xfff2d5,1.25);
  sun.position.set(24,38,18);
  scene.add(sun);

  raycaster=new THREE.Raycaster();
}

function stopRendererOnly(){
  cancelAnimationFrame(animId);
  if(renderer){
    renderer.dispose();
    renderer.domElement.remove();
    renderer=null;
  }
}

function terrainHeight(x,z){
  const h1=Math.sin(x*0.10)*1.15;
  const h2=Math.cos(z*0.13)*0.85;
  const h3=Math.sin((x+z)*0.055)*0.75;

  // Valles más planos cerca de las zonas de aparición.
  const spawnFlatten=Math.max(
    Math.exp(-((x+27)*(x+27)+z*z)/85),
    Math.exp(-((x-27)*(x-27)+z*z)/85)
  );

  return (h1+h2+h3)*(1-spawnFlatten*0.72);
}

function buildMap(){
  const geo=new THREE.PlaneGeometry(90,58,44,30);
  const pos=geo.attributes.position;

  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i);
    const localY=pos.getY(i);
    const worldZ=-localY;
    pos.setZ(i,terrainHeight(x,worldZ));
  }

  pos.needsUpdate=true;
  geo.computeVertexNormals();

  const grassMat=new THREE.MeshLambertMaterial({
    color:0x58783d,
    side:THREE.DoubleSide
  });

  const ground=new THREE.Mesh(geo,grassMat);
  ground.rotation.x=-Math.PI/2;
  scene.add(ground);

  // Caminos de tierra sencillos.
  const pathMat=new THREE.MeshLambertMaterial({color:0x8a7656});
  addPath(0,0,5,52,pathMat);
  addPath(-16,-8,25,4,pathMat);
  addPath(16,9,24,4,pathMat);

  // Coberturas de concreto/madera.
  const wallMat=new THREE.MeshLambertMaterial({color:0x666d72});
  const specs=[
    [0,-9,4,3,10],
    [0,11,4,3,9],
    [-10,1,5,3,4],
    [10,-1,5,3,4],
    [-20,-12,6,3,3],
    [20,12,6,3,3]
  ];

  for(const s of specs){
    addBoxObstacle(s[0],s[1],s[2],s[3],s[4],wallMat);
  }

  // Pequeñas cajas.
  const crateMat=new THREE.MeshLambertMaterial({color:0x765c3b});
  [
    [-6,-16,2.2,2.2,2.2],
    [7,15,2.2,2.2,2.2],
    [-16,8,2.5,2,2.5],
    [17,-8,2.5,2,2.5]
  ].forEach(s=>addBoxObstacle(s[0],s[1],s[2],s[3],s[4],crateMat));

  addTrees();
}

function addPath(x,z,w,d,mat){
  const g=new THREE.PlaneGeometry(w,d);
  const m=new THREE.Mesh(g,mat);
  m.rotation.x=-Math.PI/2;
  m.position.set(x,terrainHeight(x,z)+0.035,z);
  scene.add(m);
}

function addBoxObstacle(x,z,w,h,d,mat){
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
  mesh.position.set(x,terrainHeight(x,z)+h/2,z);
  scene.add(mesh);
  obstacles.push({type:'box',mesh,x,z,w,d});
}

function addTrees(){
  const trunkMat=new THREE.MeshLambertMaterial({color:0x65482e});
  const leafMat=new THREE.MeshLambertMaterial({color:0x2f6332});
  const darkLeafMat=new THREE.MeshLambertMaterial({color:0x28582d});

  const fixed=[
    [-34,-18],[-32,-8],[-34,12],[-29,20],
    [34,-18],[32,-8],[34,8],[30,20],
    [-19,-22],[-8,-23],[9,-23],[20,-22],
    [-21,22],[-8,23],[10,23],[22,21],
    [-15,-14],[15,14],[-19,14],[18,-15],
    [-12,12],[13,-12]
  ];

  for(let i=0;i<fixed.length;i++){
    const [x,z]=fixed[i];
    const scale=0.82+(i%5)*0.08;
    addTree(x,z,scale,trunkMat,i%2?leafMat:darkLeafMat);
  }
}

function addTree(x,z,scale,trunkMat,leafMat){
  const group=new THREE.Group();

  const trunk=new THREE.Mesh(
    new THREE.CylinderGeometry(0.22*scale,0.30*scale,2.5*scale,7),
    trunkMat
  );
  trunk.position.y=1.25*scale;
  group.add(trunk);

  const crown1=new THREE.Mesh(
    new THREE.ConeGeometry(1.35*scale,2.7*scale,8),
    leafMat
  );
  crown1.position.y=3.0*scale;
  group.add(crown1);

  const crown2=new THREE.Mesh(
    new THREE.ConeGeometry(1.05*scale,2.1*scale,8),
    leafMat
  );
  crown2.position.y=4.1*scale;
  group.add(crown2);

  group.position.set(x,terrainHeight(x,z),z);
  scene.add(group);

  trees.push(group);
  obstacles.push({type:'circle',x,z,r:0.58*scale});
}

function buildWeapon(){
  weapon=new THREE.Group();

  const metalDark=new THREE.MeshLambertMaterial({color:0x1a1d1f});
  const metalMid=new THREE.MeshLambertMaterial({color:0x34393d});
  const wood=new THREE.MeshLambertMaterial({color:0x7b4d2e});
  const woodDark=new THREE.MeshLambertMaterial({color:0x5b351f});
  const brass=new THREE.MeshLambertMaterial({color:0xa98533});

  // Receptor largo del AK.
  const receiver=new THREE.Mesh(
    new THREE.BoxGeometry(0.20,0.20,0.55),
    metalMid
  );
  receiver.position.set(0,0,0.02);
  weapon.add(receiver);

  // Tapa superior.
  const dustCover=new THREE.Mesh(
    new THREE.BoxGeometry(0.19,0.08,0.48),
    metalDark
  );
  dustCover.position.set(0,0.125,0.02);
  weapon.add(dustCover);

  // Guardamanos de madera.
  const handguard=new THREE.Mesh(
    new THREE.BoxGeometry(0.19,0.18,0.46),
    wood
  );
  handguard.position.set(0,-0.005,-0.49);
  weapon.add(handguard);

  // Tubo de gases.
  const gasTube=new THREE.Mesh(
    new THREE.CylinderGeometry(0.027,0.027,0.45,8),
    metalDark
  );
  gasTube.rotation.x=Math.PI/2;
  gasTube.position.set(0,0.11,-0.50);
  weapon.add(gasTube);

  // Cañón.
  const barrel=new THREE.Mesh(
    new THREE.CylinderGeometry(0.022,0.026,0.72,10),
    metalDark
  );
  barrel.rotation.x=Math.PI/2;
  barrel.position.set(0,0,-0.95);
  weapon.add(barrel);

  // Freno de boca.
  const muzzleBrake=new THREE.Mesh(
    new THREE.CylinderGeometry(0.036,0.036,0.15,10),
    metalMid
  );
  muzzleBrake.rotation.x=Math.PI/2;
  muzzleBrake.position.set(0,0,-1.37);
  weapon.add(muzzleBrake);

  // Culata de madera.
  const stock=new THREE.Mesh(
    new THREE.BoxGeometry(0.20,0.22,0.52),
    wood
  );
  stock.position.set(0,-0.015,0.53);
  weapon.add(stock);

  const stockEnd=new THREE.Mesh(
    new THREE.BoxGeometry(0.21,0.25,0.08),
    woodDark
  );
  stockEnd.position.set(0,-0.015,0.84);
  weapon.add(stockEnd);

  // Pistolete.
  const grip=new THREE.Mesh(
    new THREE.BoxGeometry(0.12,0.31,0.16),
    woodDark
  );
  grip.position.set(0,-0.22,0.18);
  grip.rotation.x=-0.20;
  weapon.add(grip);

  // Cargador curvo del AK, hecho en dos segmentos.
  const magTop=new THREE.Mesh(
    new THREE.BoxGeometry(0.13,0.26,0.20),
    metalDark
  );
  magTop.position.set(0,-0.24,-0.05);
  magTop.rotation.x=0.18;
  weapon.add(magTop);

  const magBottom=new THREE.Mesh(
    new THREE.BoxGeometry(0.13,0.24,0.19),
    metalDark
  );
  magBottom.position.set(0,-0.42,0.005);
  magBottom.rotation.x=0.38;
  weapon.add(magBottom);

  magMesh=new THREE.Group();
  magMesh.add(magTop);
  magMesh.add(magBottom);
  // Re-parent the magazine pieces into a dedicated group.
  weapon.remove(magTop);
  weapon.remove(magBottom);
  magTop.position.set(0,0,0);
  magBottom.position.set(0,-0.18,0.055);
  magMesh.position.set(0,-0.24,-0.05);
  magMesh.rotation.x=0.18;
  weapon.add(magMesh);

  // Mira trasera simple.
  const rearSight=new THREE.Mesh(
    new THREE.BoxGeometry(0.08,0.07,0.08),
    metalDark
  );
  rearSight.position.set(0,0.17,-0.12);
  weapon.add(rearSight);

  // Mira frontal.
  const frontSightBase=new THREE.Mesh(
    new THREE.BoxGeometry(0.075,0.04,0.07),
    metalDark
  );
  frontSightBase.position.set(0,0.12,-0.88);
  weapon.add(frontSightBase);

  const frontSightPost=new THREE.Mesh(
    new THREE.BoxGeometry(0.018,0.12,0.026),
    metalDark
  );
  frontSightPost.position.set(0,0.19,-0.88);
  weapon.add(frontSightPost);

  // Palanca de carga visible.
  const chargingHandle=new THREE.Mesh(
    new THREE.BoxGeometry(0.08,0.035,0.08),
    metalDark
  );
  chargingHandle.position.set(0.13,0.06,0.02);
  weapon.add(chargingHandle);
  weapon.userData.chargingHandle=chargingHandle;

  // Puerto de expulsión.
  const ejectionPort=new THREE.Mesh(
    new THREE.BoxGeometry(0.012,0.075,0.13),
    brass
  );
  ejectionPort.position.set(0.106,0.02,-0.02);
  weapon.add(ejectionPort);

  muzzleFlash=new THREE.Mesh(
    new THREE.SphereGeometry(0.06,6,4),
    new THREE.MeshBasicMaterial({color:0xffdd66})
  );
  muzzleFlash.position.set(0,0,-1.47);
  muzzleFlash.visible=false;
  weapon.add(muzzleFlash);

  weapon.userData.hipPos=new THREE.Vector3(0.38,-0.30,-0.76);
  weapon.userData.aimPos=new THREE.Vector3(0,-0.235,-0.56);
  weapon.userData.hipRot=new THREE.Euler(-0.06,-0.05,0);
  weapon.userData.aimRot=new THREE.Euler(-0.012,0,0);

  weapon.position.copy(weapon.userData.hipPos);
  weapon.rotation.copy(weapon.userData.hipRot);

  camera.add(weapon);
}
function makeBot(team,x,z){
  const group=new THREE.Group();

  const body=new THREE.Mesh(
    new THREE.BoxGeometry(0.8,1.35,0.55),
    new THREE.MeshLambertMaterial({color:team==='blue'?0x3d8cff:0xff4c4c})
  );
  body.position.y=1;
  group.add(body);

  const head=new THREE.Mesh(
    new THREE.BoxGeometry(0.55,0.55,0.55),
    new THREE.MeshLambertMaterial({color:0xd8b08b})
  );
  head.position.y=1.95;
  group.add(head);

  const gun=new THREE.Mesh(
    new THREE.BoxGeometry(0.12,0.12,0.85),
    new THREE.MeshLambertMaterial({color:0x202428})
  );
  gun.position.set(0.32,1.35,-0.42);
  group.add(gun);

  group.position.set(x,terrainHeight(x,z),z);
  scene.add(group);

  return {
    mesh:group,
    body,
    team,
    hp:100,
    speed:3.3+Math.random()*1.2,
    cd:Math.random()
  };
}

function spawnBots(n){
  for(let i=0;i<n;i++){
    bots.push(makeBot('blue',-29+Math.random()*8,-17+Math.random()*34));
    bots.push(makeBot('red',21+Math.random()*8,-17+Math.random()*34));
  }
}

function animate(){
  if(!running)return;
  animId=requestAnimationFrame(animate);

  const dt=Math.min(clock.getDelta(),0.033);

  updatePlayer(dt);
  updateBots(dt);
  updateCasings(dt);
  updateWeapon(dt);

  blueScoreEl.textContent=blueScore;
  redScoreEl.textContent=redScore;
  statusEl.textContent=player.reload>0 ? `Vida ${Math.max(0,Math.round(player.hp))} · RECARGANDO...` : `Vida ${Math.max(0,Math.round(player.hp))} · Munición ${player.ammo}`;

  renderer.render(scene,camera);
}

function startReload(){
  if(!running)return;
  if(player.reload>0)return;
  if(player.ammo>=30)return;

  player.reload=2.15;
  reloadAnim=0;
  reloadPhase=1;
  isAiming=false;
  const ab=document.getElementById('aimBtn');
  if(ab)ab.textContent='APUNTAR';
}

function updatePlayer(dt){
  player.shootCd-=dt;

  if(player.reload>0){
    player.reload-=dt;
    reloadAnim+=dt;

    if(player.reload<=0){
      player.reload=0;
      player.ammo=30;
      reloadAnim=0;
      reloadPhase=0;
    }
  }

  camera.rotation.order='YXZ';
  camera.rotation.y=yaw;
  camera.rotation.x=pitch;

  const forward=new THREE.Vector3(-Math.sin(yaw),0,-Math.cos(yaw));
  const right=new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw));
  const move=new THREE.Vector3();

  if(keys['w']||keys['arrowup'])move.add(forward);
  if(keys['s']||keys['arrowdown'])move.sub(forward);
  if(keys['d']||keys['arrowright'])move.add(right);
  if(keys['a']||keys['arrowleft'])move.sub(right);

  // Joystick analógico para celular, estilo battle royale.
  if(Math.abs(joystickMove.y)>0.03){
    move.addScaledVector(forward,-joystickMove.y);
  }
  if(Math.abs(joystickMove.x)>0.03){
    move.addScaledVector(right,joystickMove.x);
  }

  if(move.lengthSq()>0){
    move.normalize().multiplyScalar(player.speed*dt);
    const next=camera.position.clone().add(move);

    if(!pointBlocked(next.x,next.z)){
      camera.position.x=next.x;
      camera.position.z=next.z;
    }
  }

  camera.position.x=Math.max(-42,Math.min(42,camera.position.x));
  camera.position.z=Math.max(-27,Math.min(27,camera.position.z));
  camera.position.y=terrainHeight(camera.position.x,camera.position.z)+1.7;

  if(player.hp<=0){
    redScore++;
    player.hp=100;
    player.ammo=30;
    camera.position.set(-28,terrainHeight(-28,0)+1.7,0);
  }
}

function updateWeapon(dt){
  recoil=Math.max(0,recoil-dt*8.5);

  const targetAim=(isAiming && player.reload<=0)?1:0;
  const aimSpeed=10;
  aimBlend += (targetAim-aimBlend)*Math.min(1,dt*aimSpeed);

  if(weapon){
    const hip=weapon.userData.hipPos;
    const aim=weapon.userData.aimPos;

    weapon.position.set(
      THREE.MathUtils.lerp(hip.x,aim.x,aimBlend),
      THREE.MathUtils.lerp(hip.y,aim.y,aimBlend),
      THREE.MathUtils.lerp(hip.z,aim.z,aimBlend)
    );

    const hr=weapon.userData.hipRot;
    const ar=weapon.userData.aimRot;

    weapon.rotation.set(
      THREE.MathUtils.lerp(hr.x,ar.x,aimBlend)+recoil*0.055,
      THREE.MathUtils.lerp(hr.y,ar.y,aimBlend),
      THREE.MathUtils.lerp(hr.z,ar.z,aimBlend)
    );

    weapon.position.z += recoil*0.085;

    if(isAiming && player.reload<=0){
      const breathe=Math.sin(performance.now()*0.0024)*0.0018;
      weapon.position.y+=breathe;
    }

    // Animación de recarga del AK-47.
    if(player.reload>0){
      const t=reloadAnim;

      // Inclina el arma para ver el cargador.
      const tilt=Math.min(1,t/0.28);
      weapon.rotation.z += 0.42*tilt;
      weapon.rotation.x += 0.12*tilt;
      weapon.position.x += 0.08*tilt;
      weapon.position.y -= 0.05*tilt;

      if(magMesh){
        // 0.35 - 0.85 s: sacar cargador.
        if(t>=0.35 && t<0.85){
          const p=(t-0.35)/0.50;
          magMesh.position.y=-0.24-0.34*p;
          magMesh.rotation.x=0.18+0.35*p;
        }
        // 0.85 - 1.15 s: cargador fuera.
        else if(t>=0.85 && t<1.15){
          magMesh.position.y=-0.58;
          magMesh.rotation.x=0.53;
        }
        // 1.15 - 1.55 s: insertar cargador nuevo.
        else if(t>=1.15 && t<1.55){
          const p=(t-1.15)/0.40;
          magMesh.position.y=-0.58+0.34*p;
          magMesh.rotation.x=0.53-0.35*p;
        }
        else if(t>=1.55){
          magMesh.position.y=-0.24;
          magMesh.rotation.x=0.18;
        }
      }

      // 1.55 - 1.95 s: mover palanca de carga.
      const ch=weapon.userData.chargingHandle;
      if(ch){
        ch.position.z=0.02;
        if(t>=1.55 && t<1.75){
          const p=(t-1.55)/0.20;
          ch.position.z=0.02+0.16*p;
        }else if(t>=1.75 && t<1.95){
          const p=(t-1.75)/0.20;
          ch.position.z=0.18-0.16*p;
        }
      }
    }else{
      if(magMesh){
        magMesh.position.y=-0.24;
        magMesh.rotation.x=0.18;
      }
      const ch=weapon.userData.chargingHandle;
      if(ch)ch.position.z=0.02;
    }
  }

  if(camera){
    const desiredFov=(isAiming && player.reload<=0)?58:72;
    camera.fov += (desiredFov-camera.fov)*Math.min(1,dt*10);
    camera.updateProjectionMatrix();
  }

  if(muzzleFlash){
    muzzleFlash.visible=recoil>0.68 && player.reload<=0;
  }
}
function updateBots(dt){
  for(const b of bots){
    b.cd-=dt;

    let tx,tz,targetBot=null;

    if(b.team==='red'){
      tx=camera.position.x;
      tz=camera.position.z;
    }else{
      targetBot=findNearestEnemyBot(b);
      if(!targetBot)continue;
      tx=targetBot.mesh.position.x;
      tz=targetBot.mesh.position.z;
    }

    const dx=tx-b.mesh.position.x;
    const dz=tz-b.mesh.position.z;
    const dist=Math.hypot(dx,dz)||1;

    b.mesh.rotation.y=Math.atan2(dx,dz);

    if(dist>2.7){
      const nx=b.mesh.position.x+(dx/dist)*b.speed*dt;
      const nz=b.mesh.position.z+(dz/dist)*b.speed*dt;

      if(!pointBlocked(nx,nz)){
        b.mesh.position.x=nx;
        b.mesh.position.z=nz;
        b.mesh.position.y=terrainHeight(nx,nz);
      }
    }

    if(b.cd<=0 && dist<20){
      if(b.team==='red'){
        player.hp-=11+Math.random()*7;
      }else if(targetBot){
        targetBot.hp-=18;

        if(targetBot.hp<=0){
          blueScore++;
          respawnBot(targetBot);
        }
      }

      b.cd=0.32+Math.random()*0.28;
    }
  }
}

function findNearestEnemyBot(bot){
  let best=null;
  let bestD=Infinity;

  for(const e of bots){
    if(e.team===bot.team)continue;

    const dx=e.mesh.position.x-bot.mesh.position.x;
    const dz=e.mesh.position.z-bot.mesh.position.z;
    const d=dx*dx+dz*dz;

    if(d<bestD){
      bestD=d;
      best=e;
    }
  }

  return best;
}

function shootPlayer(){
  if(!running || player.reload>0 || player.shootCd>0 || player.ammo<=0)return;

  player.ammo--;
  player.shootCd=0.15;
  recoil=1;

  ejectCasing();

  const spread=isAiming?0.003:0.018;
  raycaster.setFromCamera(
    new THREE.Vector2(
      (Math.random()-.5)*spread,
      (Math.random()-.5)*spread
    ),
    camera
  );

  const enemyBodies=bots.filter(b=>b.team==='red').map(b=>b.body);
  const hits=raycaster.intersectObjects(enemyBodies,false);

  if(hits.length){
    const hit=hits[0].object;
    const bot=bots.find(b=>b.body===hit);

    if(bot){
      bot.hp-=34;

      if(bot.hp<=0){
        blueScore++;
        respawnBot(bot);
      }
    }
  }

  if(player.ammo<=0){
    setTimeout(()=>startReload(),120);
  }
}

function ejectCasing(){
  if(!camera)return;

  const mat=new THREE.MeshLambertMaterial({color:0xc89b3c});
  const mesh=new THREE.Mesh(
    new THREE.CylinderGeometry(0.025,0.025,0.10,7),
    mat
  );
  mesh.rotation.z=Math.PI/2;

  const p=new THREE.Vector3(0.36,-0.18,-0.55);
  camera.localToWorld(p);
  mesh.position.copy(p);
  scene.add(mesh);

  const right=new THREE.Vector3(1,0,0).applyQuaternion(camera.quaternion);
  const up=new THREE.Vector3(0,1,0);
  const forward=new THREE.Vector3(0,0,-1).applyQuaternion(camera.quaternion);

  const velocity=right.multiplyScalar(2.1+Math.random()*0.9)
    .add(up.multiplyScalar(1.4+Math.random()*0.7))
    .add(forward.multiplyScalar(-0.3+Math.random()*0.35));

  casings.push({
    mesh,
    velocity,
    spin:new THREE.Vector3(
      (Math.random()-.5)*12,
      (Math.random()-.5)*12,
      (Math.random()-.5)*12
    ),
    life:3.2
  });

  // Limita la cantidad para no bajar los FPS.
  if(casings.length>40){
    const old=casings.shift();
    scene.remove(old.mesh);
    old.mesh.geometry.dispose();
    old.mesh.material.dispose();
  }
}

function updateCasings(dt){
  for(let i=casings.length-1;i>=0;i--){
    const c=casings[i];
    c.life-=dt;

    c.velocity.y-=8.8*dt;
    c.mesh.position.addScaledVector(c.velocity,dt);
    c.mesh.rotation.x+=c.spin.x*dt;
    c.mesh.rotation.y+=c.spin.y*dt;
    c.mesh.rotation.z+=c.spin.z*dt;

    const floor=terrainHeight(c.mesh.position.x,c.mesh.position.z)+0.04;

    if(c.mesh.position.y<floor){
      c.mesh.position.y=floor;
      c.velocity.y=Math.abs(c.velocity.y)*0.24;
      c.velocity.x*=0.65;
      c.velocity.z*=0.65;
      c.spin.multiplyScalar(0.72);
    }

    if(c.life<=0){
      scene.remove(c.mesh);
      c.mesh.geometry.dispose();
      c.mesh.material.dispose();
      casings.splice(i,1);
    }
  }
}

function respawnBot(bot){
  bot.hp=100;

  bot.mesh.position.x=bot.team==='blue'
    ? -29+Math.random()*8
    : 21+Math.random()*8;

  bot.mesh.position.z=-17+Math.random()*34;
  bot.mesh.position.y=terrainHeight(bot.mesh.position.x,bot.mesh.position.z);
  bot.cd=1;
}

function pointBlocked(x,z){
  for(const o of obstacles){
    if(o.type==='box'){
      if(
        Math.abs(x-o.x)<o.w/2+0.45 &&
        Math.abs(z-o.z)<o.d/2+0.45
      ){
        return true;
      }
    }else if(o.type==='circle'){
      const dx=x-o.x;
      const dz=z-o.z;
      if(dx*dx+dz*dz<(o.r+0.42)*(o.r+0.42)){
        return true;
      }
    }
  }

  return false;
}

addEventListener('keydown',e=>{
  keys[e.key.toLowerCase()]=true;

  if(e.key.toLowerCase()==='r'){
    startReload();
  }

  if(e.key==='Escape' && running){
    running=false;
    isAiming=false;
    aimBlend=0;
    stopRendererOnly();
    game.classList.add('hidden');
    menu.classList.remove('hidden');
  }
});

addEventListener('keyup',e=>{
  keys[e.key.toLowerCase()]=false;
});

addEventListener('mousemove',e=>{
  if(!running)return;

  if(document.pointerLockElement===renderer?.domElement){
    yaw-=e.movementX*0.0022;
    pitch-=e.movementY*0.0022;
    pitch=Math.max(-1.35,Math.min(1.35,pitch));
  }
});


document.addEventListener('contextmenu',e=>{
  if(running)e.preventDefault();
});


document.addEventListener('mousedown',e=>{
  if(!running)return;

  if(e.button===2){
    if(player.reload<=0){
      isAiming=!isAiming;
    }
    e.preventDefault();
  }
});

document.addEventListener('mousedown',()=>{
  if(!running)return;

  if(matchMedia('(pointer:fine)').matches){
    if(document.pointerLockElement!==renderer.domElement){
      renderer.domElement.requestPointerLock?.();
    }else{
      shootPlayer();
    }
  }
});

renderHost.addEventListener('touchstart',e=>{
  if(!running)return;
  const t=e.touches[0];
  touchingLook=true;
  lastTouchX=t.clientX;
  lastTouchY=t.clientY;
},{passive:true});

renderHost.addEventListener('touchmove',e=>{
  if(!running||!touchingLook)return;
  const t=e.touches[0];
  const dx=t.clientX-lastTouchX;
  const dy=t.clientY-lastTouchY;

  yaw-=dx*0.006;
  pitch-=dy*0.006;
  pitch=Math.max(-1.25,Math.min(1.25,pitch));

  lastTouchX=t.clientX;
  lastTouchY=t.clientY;
},{passive:true});

renderHost.addEventListener('touchend',()=>{
  touchingLook=false;
},{passive:true});



const joystick=document.getElementById('joystick');
const joystickKnob=document.getElementById('joystickKnob');
let joystickPointerId=null;

function updateJoystickFromPointer(clientX,clientY){
  if(!joystick||!joystickKnob)return;

  const rect=joystick.getBoundingClientRect();
  const cx=rect.left+rect.width/2;
  const cy=rect.top+rect.height/2;

  let dx=clientX-cx;
  let dy=clientY-cy;

  const max=rect.width*0.34;
  const len=Math.hypot(dx,dy);

  if(len>max){
    dx=dx/len*max;
    dy=dy/len*max;
  }

  joystickMove.x=dx/max;
  joystickMove.y=dy/max;

  joystickKnob.style.transform=
    `translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px))`;
}

function resetJoystick(){
  joystickMove.x=0;
  joystickMove.y=0;
  if(joystickKnob){
    joystickKnob.style.transform='translate(-50%,-50%)';
  }
}

if(joystick){
  joystick.addEventListener('pointerdown',e=>{
    e.preventDefault();
    joystickPointerId=e.pointerId;
    joystick.setPointerCapture?.(e.pointerId);
    updateJoystickFromPointer(e.clientX,e.clientY);
  });

  joystick.addEventListener('pointermove',e=>{
    if(e.pointerId!==joystickPointerId)return;
    e.preventDefault();
    updateJoystickFromPointer(e.clientX,e.clientY);
  });

  const endJoystick=e=>{
    if(e.pointerId!==joystickPointerId)return;
    joystickPointerId=null;
    resetJoystick();
  };

  joystick.addEventListener('pointerup',endJoystick);
  joystick.addEventListener('pointercancel',endJoystick);
  joystick.addEventListener('lostpointercapture',()=>{
    joystickPointerId=null;
    resetJoystick();
  });
}


const aimBtn=document.getElementById('aimBtn');

if(aimBtn){
  aimBtn.addEventListener('pointerdown',e=>{
    e.preventDefault();
    if(!running || player.reload>0)return;
    isAiming=!isAiming;
    aimBtn.textContent=isAiming?'SALIR MIRA':'APUNTAR';
  });
}

document.getElementById('fireBtn').addEventListener('touchstart',e=>{
  e.preventDefault();
  shootPlayer();
},{passive:false});

document.getElementById('fireBtn').addEventListener('mousedown',shootPlayer);

addEventListener('resize',()=>{
  if(!renderer||!camera)return;

  camera.aspect=innerWidth/innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth,innerHeight,false);
});
