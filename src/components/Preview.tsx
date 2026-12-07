import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Part } from "../lib/cardGeometry";

interface Props {
  parts: Part[];
  fitKey: string;
}

export default function Preview({ parts, fitKey }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    group: THREE.Group;
    lastFit: string;
  } | null>(null);

  // инициализация сцены
  useEffect(() => {
    const host = hostRef.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    host.appendChild(renderer.domElement);
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.style.display = "block";

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 1, 2000);
    camera.up.set(0, 1, 0);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;

    scene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 1.4));
    const d1 = new THREE.DirectionalLight(0xffffff, 1.8);
    d1.position.set(80, 120, 200);
    scene.add(d1);
    const d2 = new THREE.DirectionalLight(0xaaccff, 0.8);
    d2.position.set(-150, -50, -120);
    scene.add(d2);

    const group = new THREE.Group();
    scene.add(group);

    const resize = () => {
      const w = host.clientWidth, h = host.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    let raf = 0;
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();

    stateRef.current = { renderer, scene, camera, controls, group, lastFit: "" };
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      host.removeChild(renderer.domElement);
      stateRef.current = null;
    };
  }, []);

  // обновление деталей
  useEffect(() => {
    const st = stateRef.current;
    if (!st) return;
    const { group } = st;
    while (group.children.length) {
      const ch = group.children[0] as THREE.Mesh;
      group.remove(ch);
      (ch.material as THREE.Material).dispose();
    }
    const box = new THREE.Box3();
    for (const part of parts) {
      const mesh = new THREE.Mesh(
        part.geo,
        new THREE.MeshStandardMaterial({ color: part.color, roughness: 0.55, metalness: 0.05 })
      );
      // нормали по граням
      part.geo.computeVertexNormals();
      group.add(mesh);
      part.geo.computeBoundingBox();
      box.union(part.geo.boundingBox!);
    }
    if (st.lastFit !== fitKey && !box.isEmpty()) {
      st.lastFit = fitKey;
      const c = box.getCenter(new THREE.Vector3());
      const s = box.getSize(new THREE.Vector3());
      const dist = Math.max(s.x, s.y * 1.6) * 1.35 + 40;
      st.controls.target.copy(c);
      st.camera.position.set(c.x + dist * 0.15, c.y - dist * 0.45, c.z + dist * 0.85);
      st.camera.lookAt(c);
      st.controls.update();
    }
  }, [parts, fitKey]);

  return <div ref={hostRef} className="h-full w-full" />;
}
