// A model for the tests to work on: one plain cube standing on the ground, loaded as a
// model's part is. It is in no file.
import * as THREE from "three"
import { MeshBVH } from "three-mesh-bvh"

import type { Part } from "@/lib/model"
import type { LoadedModel, Skin } from "./load"

/** How big the cube is, in mm a side. */
const SIDE = 40

export function cubeModel(): LoadedModel {
  const geometry = new THREE.BoxGeometry(SIDE, SIDE, SIDE)
  geometry.translate(0, 0, SIDE / 2)
  geometry.computeBoundingBox()
  geometry.boundsTree = new MeshBVH(geometry, { indirect: true })
  // a box is drawn as two triangles a side
  const skin: Skin = {
    geometry,
    color: null,
    faceOf: Uint32Array.from({ length: 12 }, (_, triangle) => triangle >> 1),
  }
  const part: Part = {
    id: "cube",
    label: "Cube",
    group: "cubes",
    file: "",
    edges: null,
    color: "#aeb2b9",
    paint: "all",
    matrix: null,
    explode: [0, 0, 0],
    metal: false,
    clear: false,
    mesh: false,
    board: null,
  }
  const box = geometry.boundingBox!.clone()
  const nowhere = new THREE.Vector3()
  return {
    worked: false,
    model: {
      title: null,
      reference: null,
      parts: [part],
      groups: [{ id: "cubes", label: "Cubes", shell: false }],
      keepouts: [],
      keepoutsLabel: "",
      downloads: [],
    },
    parts: [
      {
        part,
        skins: [skin],
        // (no test here goes by its lines)
        edges: new Float32Array(0),
        contours: { ends: new Float32Array(0), ways: new Float32Array(0) },
        solid: true,
        turn: 0,
        boards: false,
        box,
        home: new THREE.Matrix4(),
        piece: 0,
        away: nowhere,
        alone: nowhere,
        faces: 6,
      },
    ],
    box: box.clone(),
    further: false,
  }
}
