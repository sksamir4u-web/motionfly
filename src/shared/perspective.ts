import {gsap} from 'gsap';
// Fixed motion curves, sampled by frame time rather than the wall clock.
const settle=gsap.parseEase('power3.out');
const accent=gsap.parseEase('sine.inOut');
// Use a CPU-projected Three.js camera to keep deterministic Canvas exports without a second GPU context.
import {PerspectiveCamera,Vector3,Matrix4} from 'three';
const camera=new PerspectiveCamera(36,1,1,4000);
camera.position.z=800;
camera.updateMatrixWorld();
const unit=800*Math.tan(Math.PI/10);
const depth=new Matrix4(),point=new Vector3();
export function tiltStage(c:CanvasRenderingContext2D,age:number,energy:number,side:number){
  const envelope=1-settle(Math.min(1,Math.max(0,age)/1450));
  const yaw=side*(.42*envelope+.055*Math.sin(age*.002));
  depth.makeRotationY(yaw);
  depth.setPosition(0,0,accent(Math.min(1,Math.max(0,energy)))*24-85*envelope);
  const project=(x:number,z:number)=>point.set(x,0,z).applyMatrix4(depth).project(camera).x*unit;
  const shift=project(0,55);
  const span=(project(170,0)-project(-170,0))/340;
  c.transform(span,Math.sin(yaw)*.07,0,1-.065*envelope,shift,0);
}
