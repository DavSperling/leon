'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { HorizontalBlurShader } from 'three/examples/jsm/shaders/HorizontalBlurShader.js';
import { VerticalBlurShader } from 'three/examples/jsm/shaders/VerticalBlurShader.js';

// Les ombres douces sous les feuilles : la scène vue d'en dessous en profondeur, floutée deux fois, posée au sol.
// Repris de ContactShadows de @react-three/drei (MIT, Poimandres, https://github.com/pmndrs/drei) : le paquet
// entier tirait une vingtaine de dépendances (vidéo, vision par ordinateur) pour ces cent lignes.

type Props = {
  scale: [number, number];
  resolution: number;
  blur: number;
  far: number;
  opacity: number;
  color: string;
  position?: [number, number, number];
};

export const ContactShadows = forwardRef<THREE.Group, Props>(function ContactShadows(
  { scale, resolution, blur, far, opacity, color, position },
  ref,
) {
  const group = useRef<THREE.Group>(null);
  const cam = useRef<THREE.OrthographicCamera>(null);
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  const [width, height] = scale;
  useImperativeHandle(ref, () => group.current as THREE.Group, []);

  const kit = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(resolution, resolution);
    const targetBlur = new THREE.WebGLRenderTarget(resolution, resolution);
    target.texture.generateMipmaps = targetBlur.texture.generateMipmaps = false;
    const plane = new THREE.PlaneGeometry(width, height).rotateX(Math.PI / 2);
    const blurPlane = new THREE.Mesh(plane);
    const depth = new THREE.MeshDepthMaterial();
    depth.depthTest = depth.depthWrite = false;
    depth.onBeforeCompile = (shader) => {
      shader.uniforms.ucolor = { value: new THREE.Color(color) };
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform vec3 ucolor;\nvoid main() {')
        // l'ombre prend la couleur demandée, plus dense au contact
        .replace(
          'vec4( vec3( 1.0 - fragCoordZ ), opacity );',
          'vec4( ucolor * fragCoordZ * 2.0, ( 1.0 - fragCoordZ ) * 1.0 );',
        );
    };
    const hBlur = new THREE.ShaderMaterial(HorizontalBlurShader);
    const vBlur = new THREE.ShaderMaterial(VerticalBlurShader);
    hBlur.depthTest = vBlur.depthTest = false;
    return { target, targetBlur, plane, blurPlane, depth, hBlur, vBlur };
  }, [resolution, width, height, color]);
  // drei ne libérait rien : ici, la mémoire du GPU est rendue quand la scène part
  useEffect(
    () => () => {
      for (const d of [kit.target, kit.targetBlur, kit.plane, kit.depth, kit.hBlur, kit.vBlur])
        d.dispose();
    },
    [kit],
  );

  const blurOnce = (camera: THREE.Camera, amount: number) => {
    const { blurPlane, hBlur, vBlur, target, targetBlur } = kit;
    blurPlane.visible = true;
    blurPlane.material = hBlur;
    hBlur.uniforms.tDiffuse!.value = target.texture;
    hBlur.uniforms.h!.value = amount / 256;
    gl.setRenderTarget(targetBlur);
    gl.render(blurPlane, camera);
    blurPlane.material = vBlur;
    vBlur.uniforms.tDiffuse!.value = targetBlur.texture;
    vBlur.uniforms.v!.value = amount / 256;
    gl.setRenderTarget(target);
    gl.render(blurPlane, camera);
    blurPlane.visible = false;
  };

  useFrame(() => {
    const camera = cam.current;
    if (!camera || !group.current) return;
    const background = scene.background;
    const override = scene.overrideMaterial;
    group.current.visible = false;
    scene.background = null;
    scene.overrideMaterial = kit.depth;
    gl.setRenderTarget(kit.target);
    gl.render(scene, camera);
    blurOnce(camera, blur);
    blurOnce(camera, blur * 0.4);
    gl.setRenderTarget(null);
    group.current.visible = true;
    scene.overrideMaterial = override;
    scene.background = background;
  });

  return (
    <group ref={group} rotation-x={Math.PI / 2} position={position}>
      <mesh geometry={kit.plane} scale={[1, -1, 1]} rotation={[-Math.PI / 2, 0, 0]}>
        <meshBasicMaterial
          transparent
          map={kit.target.texture}
          opacity={opacity}
          depthWrite={false}
        />
      </mesh>
      <orthographicCamera
        ref={cam}
        args={[-width / 2, width / 2, height / 2, -height / 2, 0, far]}
      />
    </group>
  );
});
