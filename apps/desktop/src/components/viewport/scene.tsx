import * as React from "react"
import * as THREE from "three"
import { advance, Canvas, useFrame, useThree } from "@react-three/fiber"
import { Edges } from "@react-three/drei"
import { LineMaterial } from "three/addons/lines/LineMaterial.js"
import { LineSegments2 } from "three/addons/lines/LineSegments2.js"
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js"
import { acceleratedRaycast } from "three-mesh-bvh"

import type { PartRef, Vec3 } from "@shared/api"
import { materialOf, type PartMaterial } from "@shared/materials"
import { useThemeColors, type ThemeColors } from "@/lib/css-color"
import type { Finds, Found } from "@/lib/find"
import { onPosed, posed } from "@/lib/custom-tools/poses"
import { hasFigure } from "@/lib/reference"
import type { Keepout } from "@/lib/model"
import type { Turn } from "@/lib/orient"
import { MAC } from "@/lib/platform"
import type { Note, Section, Selection, View } from "@/lib/store"
import { rateWhen, useWatched } from "@/lib/watched"
import { ARRIVAL, lightAt, wayAcross, type Arriving } from "./arriving"
import { bridge } from "./bridge"
import { FoundTags, namesOf, Place, type Named } from "./found-tags"
import { GOING, Ground } from "./ground"
import { lighting, UNDER_FROM, underlit } from "./light"
import type { LoadedModel, LoadedPart } from "./load"
import { DRAG_FROM, Marquee } from "./marquee"
import { EDGE, finish, skinColour } from "./paint"
import {
  baseOf,
  grainOf,
  ownMaterial,
  physicalOf,
  studioFor,
  type Grain,
} from "./materials"
import { onlyWhereItTurns } from "./lines"
export { onlyWhereItTurns }
import { NoteMark, PartMarks } from "./part-marks"
import { passSize } from "./passes"
import { groundOf, Reference, setIn, type LoadedReference } from "./reference"
import { FOV, MODEL_TO_WORLD, REACH, Rig, toWorld } from "./rig"
import { SectionHandle, type HandleControls } from "./section-handle"
import { ShapingBox } from "./shaping-box"

// surfaces sit a hair back in the depth buffer so their own edges win cleanly
const BEHIND_EDGES = {
  polygonOffset: true,
  polygonOffsetFactor: 1.5,
  polygonOffsetUnits: 1.5,
}
const NO_CLIP = { normal: new THREE.Vector3(0, 1, 0), constant: 1e6 }
const ONE = new THREE.Vector3(1, 1, 1)
const WHITE = new THREE.Color("#ffffff")
const NOT_PICKED = () => {}
/** Stable, for a model none of whose parts have been given a material. */
const NO_MATERIALS: Record<string, PartMaterial> = {}
/** Where the light that casts the shadow on the floor in Render comes from: up, left, behind. */
const SUN = new THREE.Vector3(-0.75, 1.3, -0.35).normalize()
/** How strongly the studio lights the model in Render: under its own, so a white part keeps its shading. */
const STUDIO = 0.55

/**
 * What a model stands on in Render: a floor that is not seen but for the shadow on it,
 * of a light from nearly straight above, soft at its edges. `at` is how high it is,
 * `middle` the middle of the model over it, model mm; `across` how far across the floor
 * goes, and `reach` how far above it the model does.
 */
function Floor({
  at,
  middle,
  across,
  reach,
  dirty,
}: {
  at: number
  middle: THREE.Vector3
  across: number
  reach: number
  /** changes whenever anything casting a shadow moves, hides, or clips */
  dirty: string
}) {
  const get = useThree((state) => state.get)
  const invalidate = useThree((state) => state.invalidate)
  // (in the world, where up is y: model x, z, -y)
  const under = React.useMemo(
    () => new THREE.Vector3(middle.x, at, -middle.y),
    [middle, at]
  )
  const light = React.useMemo(() => {
    const light = new THREE.DirectionalLight(0xffffff, 0)
    light.castShadow = true
    light.shadow.mapSize.set(2048, 2048)
    light.shadow.radius = 10
    light.shadow.blurSamples = 16
    light.shadow.bias = -0.0005
    return light
  }, [])
  React.useEffect(() => () => light.dispose(), [light])
  // from up to the left and a little behind, as far off as the model is across, so that
  // the shadow falls out to the right and toward the front, where it is seen
  React.useLayoutEffect(() => {
    const height = reach * 3 + across
    light.position.copy(under).addScaledVector(SUN, height)
    light.target.position.copy(under)
    const camera = light.shadow.camera
    Object.assign(camera, {
      left: -across / 2,
      right: across / 2,
      top: across / 2,
      bottom: -across / 2,
      near: height * 0.5,
      far: height * 1.5,
    })
    camera.updateProjectionMatrix()
    get().gl.shadowMap.needsUpdate = true
    invalidate()
  }, [light, under, at, across, reach, dirty, get, invalidate])
  React.useEffect(() => {
    const { shadowMap } = get().gl
    const had = {
      enabled: shadowMap.enabled,
      type: shadowMap.type,
      autoUpdate: shadowMap.autoUpdate,
    }
    shadowMap.enabled = true
    shadowMap.type = THREE.VSMShadowMap
    // Re-render the 2048x2048 VSM shadow map only when geometry or lighting changes,
    // not on every camera orbit frame.
    shadowMap.autoUpdate = false
    shadowMap.needsUpdate = true
    invalidate()
    const stopPosed = onPosed(() => {
      shadowMap.needsUpdate = true
    })
    return () => {
      stopPosed()
      shadowMap.enabled = had.enabled
      shadowMap.type = had.type
      shadowMap.autoUpdate = had.autoUpdate
      invalidate()
    }
  }, [get, invalidate])
  return (
    <>
      <primitive object={light} />
      <primitive object={light.target} />
      <mesh
        position={under}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        raycast={NOT_PICKED}
      >
        <planeGeometry args={[across, across]} />
        <shadowMaterial transparent opacity={0.5} depthWrite={false} />
      </mesh>
    </>
  )
}

/** The studio Render lights the model with, and the model shows in what shines. */
function Studio() {
  const get = useThree((state) => state.get)
  const invalidate = useThree((state) => state.invalidate)
  React.useEffect(() => {
    const { gl, scene } = get()
    scene.environment = studioFor(gl)
    scene.environmentIntensity = STUDIO
    invalidate()
    return () => {
      scene.environment = null
      invalidate()
    }
  }, [get, invalidate])
  return null
}
const NOT_HINTED: string[] = []
/** What a part that is still to be shown coming is marked with, and one that is not. */
const TO_COME = { toCome: true }
const NOT_TO_COME = {}
/** What is only for whoever is at the view, and is left out of a picture of it. */
const PASSING = { passing: true }
/** The first model a project has is not opening, which is nothing to be told of. */
const NOT_OPENED = () => {}
/** How long after the ground has had its time to go, ms, it is taken to have gone. */
const GROUND_LATE = 200
const NOT_NAMED: Named[] = []

/** Each part's place in a list of them, which is where it first comes in it. */
function placesOf(ids: string[]): Map<string, number> {
  const at = new Map<string, number>()
  ids.forEach((id, index) => {
    if (!at.has(id)) at.set(id, index)
  })
  return at
}
// drawn in this order, so what is behind glass is tinted by it and the glass keeps its outline
const ORDER = {
  solid: 0,
  cut: 0.5,
  // the lines of a scene the model is set in: under the ground's, and the model's own
  scene: 0.8,
  ground: 0.9,
  edges: 1,
  glass: 2,
  glassEdges: 3,
  keepouts: 4,
  // over all of the model: where the parts picked out together are, where the ones
  // Claude is at work on are, and where the ones it has just made are; and then their
  // own lines, which the hint of them is not to dim
  hint: 5,
  changing: 5.5,
  arriving: 5.75,
  hinted: 6,
  // and the box a first model comes up in, over it all
  shaping: 6.5,
}

/**
 * solid: opaque. glass: see-through. wire: its lines, and its surfaces not seen but
 * hiding what is behind them. outline: its lines and nothing else, so all of them show.
 * render: as it would look made, of what it is made of, in a studio (see materials.ts).
 */
type Look = "solid" | "glass" | "wire" | "outline" | "render"

// Glass is not drawn into the picture with everything else: its layers are added up on
// their own and laid over the picture afterwards (see Glass). Each thing is drawn on the
// occasions it is marked for.
const only = (occasion: number) => {
  const layers = new THREE.Layers()
  layers.set(occasion)
  return layers
}
/** In the picture itself. */
const SEEN = only(0)
/** Among the layers of glass. */
const GLASS = only(1)
/** In front of glass: drawn with it only as far as how near it is, to hide what is behind. */
const COVER = only(2)
/** In the picture of where the parts picked out together are (see Hint). */
const HINT = only(3)
/** In the picture of where the parts Claude is at work on are (see Hint). */
const CHANGING = only(4)
/** In the picture a reference scene's lines are found in (see Reference). */
const SCENE = only(5)
/** In the picture of where the parts that have just come are (see Arrival). */
const ARRIVING = only(6)
/** Lights fall on whatever is being drawn. */
const EVERY = new THREE.Layers()
EVERY.enableAll()

/** How see-through glass is: untouched, pointed at, and picked. */
const GLASS_OPACITY = { plain: 0.2, hovered: 0.28, selected: 0.4 }
/**
 * The same for a part that is made of something clear, a window or a lens: there to be
 * looked through, so that it takes little from what is behind it until it is pointed at.
 */
const CLEAR_OPACITY = { plain: 0.05, hovered: 0.16, selected: 0.4 }
/**
 * How wide the lines of a part are, in pixels, when it is picked out; and, drawn by its
 * lines alone, when the pointer is on it. The rest are 1.
 */
const PICKED_LINE = 2
const HOVERED_LINE = 1.5
/**
 * How strongly the parts picked out together show through what is in front of them: the
 * veil over where each is, and the line round it. And how wide that line is, in pixels.
 */
const HINTED = { veil: 0.4, line: 0.7, width: 1.5, glint: 0, dim: 0, rim: 0 }
/**
 * The same for the parts Claude is at work on, which show only faintly: and how many
 * times as strongly again where the light that goes across them is.
 */
const CHANGED = {
  veil: 0.1,
  line: 0.22,
  width: 1.5,
  glint: 2.2,
  dim: 0,
  rim: 0,
}
/**
 * The same for a model Claude is looking over, all of its parts at once, where the light
 * is to be seen going across whatever colour they are, and plainly. Away from the light
 * the parts are dimmed, by this much, the way the words that say so are. And the line
 * round each is not ink but light (`rim`): faint away from the light, and bright in it,
 * over a wider stretch than the parts themselves are.
 */
const READ = { veil: 0.06, line: 0.09, width: 2.5, glint: 9, dim: 0.46, rim: 1 }
/**
 * That light as the lines of the parts have it, which are drawn each on its own: which
 * way it goes and how far along it is (kept by the Hint that draws the light), and
 * whether it is on. And how much of itself a line is away from the light, and in it.
 */
const LIGHT = {
  going: { value: new THREE.Vector3(0, 0, 0.25) },
  on: { value: 0 },
}
const LINE_LIT = { away: 0.28, in: 1.25 }
/**
 * The light that goes across the parts Claude is at work on, the way one goes across the
 * words that say so in the conversation: how often it comes by, in seconds, how far it
 * leans, in degrees, and how far one is from the next, in pixels. And how many times a
 * second the view is drawn for it, when nothing else has it drawn: the light is broad,
 * and goes no more than a tenth of its own width from one drawing to the next at this.
 * (Less often with the window behind another, and never while it cannot be seen: see
 * rateWhen.)
 */
const GLINT = { every: 2, lean: 20, apart: 640, rate: 20 }
/**
 * How the parts that have just come are shown coming (see arriving.ts). How much of
 * what they are the light hides, where it has yet to go across them. How wide the front
 * of it is, and how far behind the front the last of it goes out, as shares of the way
 * across them. How strong the line round them is, and how wide, in pixels. And what
 * glitters behind the front: how big a grain of it is, in pixels, how many of all the
 * grains there could be are lit at once, and how many times a second it is others.
 */
const ARRIVED = {
  veil: 0.85,
  front: 0.07,
  behind: 0.22,
  line: 0.9,
  width: 2,
  grain: 2,
  grains: 0.04,
  rate: 24,
}
/**
 * How a part is drawn whose turn to be shown coming has not come (see Sketch): how much
 * of a tint each of its surfaces lays over what is behind it, and how strongly its
 * lines are drawn.
 */
const SKETCHED = { fill: 0.03, line: 0.6 }
/**
 * A part that is in front of ones that have just come, as it is drawn into the picture
 * of where those are. It puts nothing of its own there; but what of them is behind it
 * counts for only so much, and is shown coming that much more faintly. It is the least
 * of the two that is kept, so that two such parts in front take no more than one does.
 */
const SHADING = {
  transparent: true,
  opacity: 0.3,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.ZeroFactor,
  blendDst: THREE.OneFactor,
  blendEquationAlpha: THREE.MinEquation,
}
/**
 * What a part is drawn in where parts that are hinted at together are told apart: a
 * colour of its own, none of them near another, for as many as sixty-four of them.
 */
const tell = (place: number) =>
  new THREE.Color().setRGB(
    ((place & 3) + 1) / 4,
    (((place >> 2) & 3) + 1) / 4,
    (((place >> 4) & 3) + 1) / 4
  )
/** How much of its own light a part gives off, picked out and under the pointer. */
const GLOW = { picked: 0.3, hovered: 0.07 }
/** How fast a part takes the selection's colour and gives it up again. */
const TINT_RATE = 16
/**
 * How much a layer of glass of some opacity counts for when the layers are added up.
 * Counted this way, the sum says exactly how much the layers let through between them.
 */
const weight = (opacity: number) => -Math.log(1 - opacity)
/**
 * How much more a layer of glass counts for, the more colour it has. Plain glass around
 * a coloured part would otherwise grey it: this way the part's colour comes through, and
 * the part with it.
 */
const COLOUR_COUNTS = 2
/** How much the colour the layers come to is deepened, so that it holds up at a glance. */
const DEEPENED = 1.35
/** How much colour a colour has, from none (a grey) to 1. */
function chroma(color: THREE.Color): number {
  const { s, l } = color.getHSL({ h: 0, s: 0, l: 0 })
  return s * (1 - Math.abs(2 * l - 1))
}
/** Layers of glass add up: each puts in its colour, and how much it counts for. */
const ADDED_UP = {
  transparent: true,
  depthWrite: false,
  premultipliedAlpha: true,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.OneFactor,
  blendDstAlpha: THREE.OneFactor,
}

// How a cut through a solid part is filled in.
//
// Each pixel has a number that is not seen, to count in. A part that the cut has opened
// is drawn with nothing but that counting: its far sides add one, its near sides take
// one off. Whole, the two cancel. Opened, the count is left off nought exactly where the
// cut passes through the part, and that is where its cut face is drawn, on the plane of
// the cut. The parts are done one after another, and two marks are kept in the same
// number: where this part's cut face is, and where any earlier part's was. A part whose
// cut face lands on an earlier one's is in the same place as that part: there it is red.
/** The bits the counting is done in. */
const COUNT = 0x3f
/** Marks where the cut face of the part being drawn is. */
const OWN = 0x40
/** Marks where the cut face of a part drawn earlier is. */
const TAKEN = 0x80
/**
 * How far a part is drawn in, in mm, before it is looked for inside another. A round
 * surface is made of flat pieces, and two that fit each other exactly overlap by slivers
 * where the pieces fall differently: this is more than those come to.
 */
const CLEARANCE = 0.1
/** What is drawn for each part's cut face, in this order. */
const STEP = { count: 0, face: 1, own: 2, drawnIn: 3, clash: 4, taken: 5 }
const cutOrder = (index: number, step: number) =>
  ORDER.cut + index * 1e-3 + step * 1e-4

/** A part drawn only to be counted: its far sides, or its near ones. */
function counting(plane: THREE.Plane, far: boolean, drawnIn: boolean) {
  const turn = far ? THREE.IncrementWrapStencilOp : THREE.DecrementWrapStencilOp
  const material = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    depthTest: false,
    side: far ? THREE.BackSide : THREE.FrontSide,
    clippingPlanes: [plane],
    stencilWrite: true,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilWriteMask: COUNT,
    stencilFail: turn,
    stencilZFail: turn,
    stencilZPass: turn,
  })
  if (drawnIn)
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nattribute vec3 inward;"
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>\ntransformed += inward * ${CLEARANCE.toFixed(3)};`
        )
    }
  return material
}

/** Changes a mark wherever the count, or a mark, is off nought, and draws nothing. */
function marking(mark: number, where: number, changed: number) {
  return new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    stencilWrite: true,
    stencilFunc: THREE.NotEqualStencilFunc,
    stencilRef: mark,
    stencilFuncMask: where,
    stencilWriteMask: changed,
    stencilZFail: THREE.ReplaceStencilOp,
    stencilZPass: THREE.ReplaceStencilOp,
  })
}

/** How far apart the lines across a cut face are kept on the screen, about, in pixels. */
const HATCH_PIXELS = 12
/** How far apart they are in the model for that, in mm: set as the view is drawn. */
const HATCH_GAP = { value: 1 }
const HATCH_INK = new THREE.Color(EDGE)
/** How much of a part's colour its cut face keeps, so that it stands apart from its sides. */
const CUT_SHADE = 0.8
/** What two parts in the same place are drawn in, where the cut shows it: not a part's colour. */
const CLASH = new THREE.Color("#e5343b")

/**
 * Draws lines across a cut face, the way a drawing marks what a cut has gone through.
 * `way` is the direction across them, and how many there are to the usual gap.
 */
const hatched =
  (way: THREE.Vector2) =>
  (shader: {
    uniforms: Record<string, { value: unknown }>
    vertexShader: string
    fragmentShader: string
  }) => {
    shader.uniforms.hatchGap = HATCH_GAP
    shader.uniforms.hatchWay = { value: way }
    shader.uniforms.hatchInk = { value: HATCH_INK }
    shader.uniforms.cutShade = { value: CUT_SHADE }
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 onCut;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nonCut = position.xy;"
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec2 onCut;
        uniform float hatchGap;
        uniform vec2 hatchWay;
        uniform vec3 hatchInk;
        uniform float cutShade;`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float across = dot(onCut, hatchWay) / hatchGap;
        float ink = 1.0 - smoothstep(0.0, fwidth(across) * 1.2, abs(fract(across - 0.5) - 0.5));
        diffuseColor.rgb = mix(diffuseColor.rgb * cutShade, hatchInk, ink * 0.45);`
      )
  }

/**
 * Makes a line fainter away from the light that goes across a model being looked over,
 * and plainer in it; and as it ever is, while there is no such light.
 */
function inTheLight(shader: {
  fragmentShader: string
  uniforms: Record<string, THREE.IUniform>
}) {
  shader.uniforms.lightGoing = LIGHT.going
  shader.uniforms.lightOn = LIGHT.on
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "void main() {",
      "uniform vec3 lightGoing;\nuniform float lightOn;\nvoid main() {"
    )
    .replace(
      "gl_FragColor = vec4( diffuseColor.rgb, alpha );",
      `gl_FragColor = vec4( diffuseColor.rgb, alpha );
      float lightAt = 0.5 + 0.5 * cos(6.2831853 * (dot(gl_FragCoord.xy, lightGoing.xy) - lightGoing.z));
      gl_FragColor.a = min(1.0, gl_FragColor.a * mix(1.0, mix(${LINE_LIT.away}, ${LINE_LIT.in}, pow(lightAt, 2.0)), lightOn));`
    )
}
/** Both, for the lines that are drawn only where a surface turns from the eye. */
function turningInTheLight(
  shader: Parameters<typeof inTheLight>[0] & {
    vertexShader: string
  }
) {
  onlyWhereItTurns(shader)
  inTheLight(shader)
}

/**
 * Whether a part is on show: with something picked out to be shown on its own, only that
 * is, and nothing that has been put out of sight.
 */
export function onShow(
  { part }: LoadedPart,
  { only, hidden }: Pick<View, "only" | "hidden">
): boolean {
  return (
    !hidden.includes(part.id) &&
    (!only ||
      (only.kind === "part" && only.id === part.id) ||
      (only.kind === "parts" && only.ids.includes(part.id)) ||
      (only.kind === "group" && only.id === part.group))
  )
}

/** The same, by a name the scene's own `onShow`, a thing to call, does not hide. */
const isOnShow = onShow

/**
 * Whether a part is drawn at all, and how, under the current view. The shading that is
 * chosen is every part's alike: in glass the whole model is seen through, and no part
 * or group of it is left solid.
 */
export function appearance(
  loaded: LoadedPart,
  view: View
): { shown: boolean; look: Look } {
  const shown = onShow(loaded, view)
  if (view.mode === "wireframe") return { shown, look: "wire" }
  // (in Render, glass is glass of its own, drawn as everything else is)
  if (view.mode === "render") return { shown, look: "render" }
  if (view.mode === "outline") return { shown, look: "outline" }
  // (a part that is made of something clear is seen through, drawn solid or not)
  if (loaded.part.clear) return { shown, look: "glass" }
  return { shown, look: view.mode === "glass" ? "glass" : "solid" }
}

/** Where a part moved by a tool is worked out, and what is left over of working it out. */
const MOVED = new THREE.Matrix4()
const NO_SCALE = new THREE.Vector3()

/**
 * The grain of a material, once it is there to be drawn: null until then, and for a
 * material with none (see materials.ts). Each is loaded once, for every part that has it.
 */
function useGrain(
  material: ReturnType<typeof ownMaterial> | null
): Grain | null {
  const found = React.useMemo(
    () => (material ? grainOf(material) : null),
    [material]
  )
  const [had, setHad] = React.useState<{ of: unknown; grain: Grain } | null>(
    null
  )
  const invalidate = useThree((state) => state.invalidate)
  React.useEffect(() => {
    if (!(found instanceof Promise)) return
    let over = false
    void found.then(
      (grain) => {
        if (over) return
        setHad({ of: found, grain })
        invalidate()
      },
      () => {
        // a picture that would not load: the material is drawn without its grain
      }
    )
    return () => {
      over = true
    }
  }, [found, invalidate])
  if (!found) return null
  if (!(found instanceof Promise)) return found
  return had?.of === found ? had.grain : null
}

/**
 * A part that an agent has made and that is still to be shown coming, as a sketch of
 * itself: its lines, in the colour what is written is, and its surfaces the least tint
 * of that, so that it is seen through and everything in it is. Where sketches are
 * one in front of another there is more of the tint, which is what gives them a shape.
 * It is drawn with the part's own lines, and is for whoever is at the view: a picture
 * of the view has the part as it is. There is as much of it as `planes` leave: what a
 * cut does, and, of a first model, what has been laid down of it so far.
 */
function Sketch({
  loaded,
  edges,
  turns,
  colour,
  planes,
}: {
  loaded: LoadedPart
  edges: LineSegmentsGeometry
  /** the outlines of its curved faces, if it has any */
  turns: LineSegmentsGeometry | null
  colour: THREE.Color
  planes: THREE.Plane[]
}) {
  const lines = React.useMemo(() => {
    const line = () =>
      new LineMaterial({
        linewidth: 1,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        opacity: SKETCHED.line,
        clippingPlanes: planes,
      })
    const drawn = new LineSegments2(edges, line())
    drawn.raycast = NOT_PICKED
    if (!turns) return [drawn]
    const turned = new LineSegments2(turns, line())
    turned.material.onBeforeCompile = turningInTheLight
    turned.raycast = NOT_PICKED
    return [drawn, turned]
  }, [edges, turns, planes])
  React.useEffect(
    () => () => {
      // (what they are drawn from is the part's own, and is kept)
      for (const line of lines) line.material.dispose()
    },
    [lines]
  )
  React.useEffect(() => {
    for (const line of lines) line.material.color.copy(colour)
  }, [lines, colour])
  return (
    <group userData={PASSING}>
      {loaded.skins.map((skin, index) => (
        <mesh
          key={index}
          geometry={skin.geometry}
          raycast={NOT_PICKED}
          renderOrder={ORDER.glass}
        >
          <meshBasicMaterial
            color={colour}
            transparent
            opacity={SKETCHED.fill}
            depthWrite={false}
            toneMapped={false}
            clippingPlanes={planes}
          />
        </mesh>
      ))}
      {lines.map((line, index) => (
        <primitive key={index} object={line} renderOrder={ORDER.glassEdges} />
      ))}
    </group>
  )
}

const PartModel = React.memo(function PartModel({
  loaded,
  look,
  cover,
  cut,
  hovered,
  selected,
  hint,
  changing,
  arriving,
  shades,
  yet = false,
  plain,
  explode,
  plane,
  laid,
  colors,
  colour,
  material,
  children,
}: {
  loaded: LoadedPart
  look: Look
  /** the colour the user has given it, if they have */
  colour: string | null
  /** the material the user has given it, as it is set, if they have: how Render draws it */
  material: PartMaterial | null
  /** what is shown with the part, and goes where it goes */
  children?: React.ReactNode
  /** there is glass about, which this part hides whatever of it is behind */
  cover: boolean
  /** its place among the parts whose cut faces are filled in, if it is one of them */
  cut: number | null
  hovered: boolean
  selected: boolean
  /**
   * Its place among the parts picked out together, which are hinted at through whatever
   * is in front of them; null if it is not one of them.
   */
  hint: number | null
  /** Its place among the parts Claude is at work on, which are hinted at likewise. */
  changing: number | null
  /** Its place among the parts that have just come, which are shown coming. */
  arriving: number | null
  /** it is not one of those, while there are some: in front of them, it shades them */
  shades: boolean
  /**
   * It is still to be shown coming, after others (see following.ts): until its turn it
   * is drawn as a sketch of itself (see Sketch), but for the picture an agent asks of
   * the view, which is of the model as it is (see Camera).
   */
  yet?: boolean
  /** picked out, but to be seen in its own colour: one is being chosen for it */
  plain: boolean
  /** how far along its way out the part is: 0 assembled, 1 the model's own distance */
  explode: number
  plane: THREE.Plane
  /** how far up the sketch of it is there, as a first model comes (see ShapingBox) */
  laid: THREE.Plane
  colors: ThemeColors
}) {
  const { part } = loaded
  const group = React.useRef<THREE.Group>(null)
  const invalidate = useThree((state) => state.invalidate)
  const glass = look === "glass"
  const rendered = look === "render"
  // its surfaces are not seen, but hide what is behind them
  const wire = look === "wire"
  // drawn by its lines alone, which then have to show against the background
  const lined = wire || look === "outline"

  const home = React.useMemo(() => {
    const position = new THREE.Vector3()
    const quaternion = new THREE.Quaternion()
    loaded.home.decompose(position, quaternion, new THREE.Vector3())
    return { position, quaternion }
  }, [loaded.home])

  const planes = React.useMemo(() => [plane], [plane])
  const sketched = React.useMemo(() => [plane, laid], [plane, laid])
  const told = React.useMemo(
    () =>
      [
        { occasion: HINT, place: hint },
        { occasion: CHANGING, place: changing },
        { occasion: ARRIVING, place: arriving },
      ].flatMap(({ occasion, place }) =>
        place === null ? [] : [{ occasion, colour: tell(place) }]
      ),
    [hint, changing, arriving]
  )
  const skinColors = React.useMemo(
    () =>
      loaded.skins.map((skin) => skinColour(loaded, skin, colors.dark, colour)),
    // (and again in a theme's colours for the palette, which skinColour reads)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loaded, colors.dark, colors.palette, colour]
  )

  const lines = React.useMemo(() => {
    const geometry = new LineSegmentsGeometry().setPositions(loaded.edges)
    const material = new LineMaterial({
      linewidth: 1, // screen pixels
      transparent: true,
      depthWrite: false,
      clippingPlanes: [plane],
    })
    material.onBeforeCompile = inTheLight
    const object = new LineSegments2(geometry, material)
    // edges are for looking at; picking goes by the surfaces
    object.raycast = () => {}
    return object
  }, [loaded.edges, plane])
  React.useEffect(
    () => () => {
      lines.geometry.dispose()
      lines.material.dispose()
    },
    [lines]
  )

  // In Render, what it is made of: the material given, or what its model says it is.
  const made = React.useMemo(
    () => materialOf(material?.material) ?? ownMaterial(part),
    [material?.material, part]
  )
  const grain = useGrain(rendered ? made : null)
  const size = React.useMemo(
    () => loaded.box.getSize(new THREE.Vector3()),
    [loaded.box]
  )
  // (one for each of its skins, which may each be in a colour of its own)
  const physicals = React.useMemo(() => {
    if (!rendered) return null
    return loaded.skins.map(() => {
      const physical = physicalOf(made, material, size, grain)
      physical.side = THREE.DoubleSide
      physical.clippingPlanes = [plane]
      Object.assign(physical, BEHIND_EDGES)
      return physical
    })
  }, [rendered, loaded.skins, made, material, size, grain, plane])
  React.useEffect(
    () => () => {
      for (const physical of physicals ?? []) physical.dispose()
    },
    [physicals]
  )
  // the colour each skin is drawn in, in Render, under its grain (see baseOf)
  const bases = React.useMemo(
    () => skinColors.map((colour) => baseOf(made, colour)),
    [made, skinColors]
  )

  // what it is drawn with to be counted, as it is and drawn in a little
  const counted = cut !== null
  const counts = React.useMemo(
    () =>
      counted
        ? [false, true].flatMap((drawnIn) =>
            [true, false].map((far) => ({
              step: drawnIn ? STEP.drawnIn : STEP.count,
              material: counting(plane, far, drawnIn),
            }))
          )
        : [],
    [counted, plane]
  )
  React.useEffect(
    () => () => {
      for (const { material } of counts) material.dispose()
    },
    [counts]
  )

  // the outlines of its curved faces, which are wherever they happen to be seen from
  const turns = React.useMemo(() => {
    const { ends, ways } = loaded.contours
    if (ends.length === 0) return null
    const geometry = new LineSegmentsGeometry().setPositions(ends)
    const each = new THREE.InstancedInterleavedBuffer(ways, 6, 1)
    geometry.setAttribute(
      "wayA",
      new THREE.InterleavedBufferAttribute(each, 3, 0)
    )
    geometry.setAttribute(
      "wayB",
      new THREE.InterleavedBufferAttribute(each, 3, 3)
    )
    const material = new LineMaterial({
      linewidth: 1,
      transparent: true,
      depthWrite: false,
      clippingPlanes: [plane],
    })
    material.onBeforeCompile = turningInTheLight
    const object = new LineSegments2(geometry, material)
    object.raycast = NOT_PICKED
    return object
  }, [loaded.contours, plane])
  React.useEffect(
    () => () => {
      turns?.geometry.dispose()
      turns?.material.dispose()
    },
    [turns]
  )

  // every part eases the explode at the same rate, so they stay in step
  // A part that is picked out turns the selection's colour, and turns back, by degrees.
  const filled = selected && !plain
  const tint = React.useRef(filled ? 1 : 0)
  const surfaces = React.useRef<(THREE.MeshStandardMaterial | null)[]>([])
  const paint = (material: THREE.MeshStandardMaterial, index: number) =>
    material.color
      .copy((rendered ? bases : skinColors)[index])
      .lerp(colors.picked, tint.current)

  const current = React.useRef(explode)
  // Where it is on its way to, pulled apart. That is another place when the model comes
  // apart another way, piece by piece or part by part, and it goes over to it.
  const way = React.useRef(loaded.away.clone())
  React.useEffect(
    () => invalidate(),
    [explode, filled, loaded.away, invalidate]
  )
  useFrame((_, delta) => {
    const to = filled ? 1 : 0
    if (tint.current !== to) {
      const next = THREE.MathUtils.damp(
        tint.current,
        to,
        TINT_RATE,
        Math.min(delta, 0.05)
      )
      tint.current = Math.abs(next - to) < 0.01 ? to : next
      surfaces.current.forEach(
        (material, index) => material && paint(material, index)
      )
      invalidate()
    }
    if (!group.current) return
    const next = THREE.MathUtils.damp(
      current.current,
      explode,
      9,
      Math.min(delta, 0.05)
    )
    // (put together, it is nowhere along the way: there is nothing to be seen going)
    const turning =
      current.current !== 0 &&
      way.current.distanceToSquared(loaded.away) > 0.0001
    if (turning)
      way.current.lerp(loaded.away, 1 - Math.exp(-9 * Math.min(delta, 0.05)))
    else way.current.copy(loaded.away)
    const moving = Math.abs(next - explode) > 0.0005 || turning
    current.current = Math.abs(next - explode) > 0.0005 ? next : explode
    // where the model has it: or, with a tool of the project's at work on it, where the
    // tool has it from there
    const pose = posed(part.id)
    if (pose)
      MOVED.multiplyMatrices(pose, loaded.home).decompose(
        group.current.position,
        group.current.quaternion,
        NO_SCALE
      )
    else {
      group.current.position.copy(home.position)
      group.current.quaternion.copy(home.quaternion)
    }
    group.current.position.addScaledVector(way.current, current.current)
    if (moving) invalidate()
  })

  // With no surfaces seen there is nothing light for a dark line to show against, so a
  // part drawn by its lines has them in the text colour instead. Picked out, a part
  // has heavier lines, drawn in full: dark ones wherever its surfaces are seen, which
  // they are in wireframe too, once it has turned the selection's colour.
  const bodied = !lined || (wire && filled)
  const line = {
    color: bodied ? EDGE : colors.foreground,
    opacity: selected ? 1 : glass ? 0.28 : look === "outline" ? 0.6 : 0.85,
    linewidth: selected ? PICKED_LINE : lined && hovered ? HOVERED_LINE : 1,
  }
  const through = part.clear ? CLEAR_OPACITY : GLASS_OPACITY
  const opacity = selected
    ? through.selected
    : hovered
      ? through.hovered
      : through.plain
  // its own lines go over the hint of it, where they are seen at all
  const lineOrder =
    told.length > 0 ? ORDER.hinted : glass ? ORDER.glassEdges : ORDER.edges
  return (
    <group ref={group}>
      {yet && (
        <Sketch
          loaded={loaded}
          edges={lines.geometry}
          turns={turns?.geometry ?? null}
          colour={colors.foreground}
          planes={sketched}
        />
      )}
      <group visible={!yet} userData={yet ? TO_COME : NOT_TO_COME}>
        {loaded.skins.map((skin, index) => (
          <React.Fragment key={index}>
            <mesh
              geometry={skin.geometry}
              raycast={acceleratedRaycast}
              // in Render, it casts its shadow on the floor
              castShadow={rendered}
              layers={glass ? GLASS : SEEN}
              userData={{ partId: part.id, skin: index, glass }}
            >
              {/* Hover and selection only retint what is already there. As an outline the
                surfaces are not drawn at all, and as wireframe they hide what is behind
                them without being seen themselves: either way they are still what a
                click lands on. Each look is a material of its own, since they differ
                in more than a material can change once it is in use. */}
              {physicals ? (
                <primitive
                  object={physicals[index]}
                  attach="material"
                  ref={(material: THREE.MeshPhysicalMaterial | null) => {
                    surfaces.current[index] = material
                    if (material) paint(material, index)
                  }}
                  // the selection's colour is seen as it is: the view's lens would grey it
                  toneMapped={!filled}
                  {...(made.glow
                    ? // what gives off light gives off its own colour
                      { emissive: bases[index] }
                    : {
                        emissive: WHITE,
                        emissiveIntensity: filled
                          ? GLOW.picked
                          : hovered && !selected
                            ? GLOW.hovered
                            : 0,
                      })}
                />
              ) : (
                <meshStandardMaterial
                  key={look}
                  // its colour is set here, and each frame that it is changing
                  ref={(material) => {
                    surfaces.current[index] = material
                    if (material) paint(material, index)
                  }}
                  visible={look !== "outline"}
                  colorWrite={!wire || filled}
                  // the selection's colour is seen as it is: the view's lens would grey it
                  toneMapped={!filled}
                  {...finish(loaded)}
                  side={THREE.DoubleSide}
                  clippingPlanes={planes}
                  {...BEHIND_EDGES}
                  {...(glass ? ADDED_UP : null)}
                  opacity={
                    glass
                      ? weight(opacity) *
                        (1 +
                          COLOUR_COUNTS *
                            chroma(filled ? colors.picked : skinColors[index]))
                      : 1
                  }
                  emissive={WHITE}
                  emissiveIntensity={
                    filled
                      ? GLOW.picked
                      : hovered && !selected
                        ? GLOW.hovered
                        : 0
                  }
                />
              )}
            </mesh>
            {cut !== null &&
              counts.map(({ step, material }, count) => (
                <mesh
                  key={count}
                  geometry={skin.geometry}
                  material={material}
                  renderOrder={cutOrder(cut, step)}
                  raycast={NOT_PICKED}
                />
              ))}
            {cover && !glass && (
              <mesh
                geometry={skin.geometry}
                layers={COVER}
                raycast={NOT_PICKED}
              >
                <meshBasicMaterial
                  colorWrite={false}
                  side={THREE.DoubleSide}
                  clippingPlanes={planes}
                  {...BEHIND_EDGES}
                />
              </mesh>
            )}
            {/* (as glass, or by its lines alone, it hides nothing that is behind it) */}
            {shades && !glass && look !== "outline" && (
              <mesh
                geometry={skin.geometry}
                layers={ARRIVING}
                raycast={NOT_PICKED}
              >
                <meshBasicMaterial
                  {...SHADING}
                  side={THREE.DoubleSide}
                  clippingPlanes={planes}
                />
              </mesh>
            )}
            {told.map(({ occasion, colour }) => (
              <mesh
                key={occasion.mask}
                geometry={skin.geometry}
                layers={occasion}
                raycast={NOT_PICKED}
              >
                <meshBasicMaterial
                  color={colour}
                  toneMapped={false}
                  side={THREE.DoubleSide}
                  clippingPlanes={planes}
                />
              </mesh>
            ))}
          </React.Fragment>
        ))}
        {/* In Render a part is as it would be made, with no lines drawn on it: but for
          the one picked out, or under the pointer, which is shown so. */}
        {(!rendered || selected || hovered) && (
          <primitive object={lines} renderOrder={lineOrder}>
            <primitive object={lines.material} attach="material" {...line} />
          </primitive>
        )}
        {/* A solid part shows where it curves by how the light falls on it: unless it is
          picked out, when it is all of a colour. */}
        {turns && (look !== "solid" || filled) && (!rendered || filled) && (
          <primitive object={turns} renderOrder={lineOrder}>
            <primitive object={turns.material} attach="material" {...line} />
          </primitive>
        )}
        {children}
      </group>
    </group>
  )
})

/** One triangle that covers the screen, whichever way the camera looks. */
const SCREEN = new THREE.BufferGeometry()
  .setAttribute(
    "position",
    new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)
  )
  .setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2))

/**
 * The glass, drawn so that it looks the same from every side.
 *
 * Laid over one another in the usual way, layers of glass come out differently according
 * to which is laid last, and which that is changes as the model is turned: a colour seen
 * from one side is gone from the next. So they are not laid over one another. Every layer
 * that nothing solid is in front of is added to a picture of its own, in any order: its
 * colour, and how much it counts for. That picture is then laid over the view once, as
 * the colour the layers come to between them, as strongly as they block what is behind.
 */
function Glass({ layers }: { layers: THREE.WebGLRenderTarget }) {
  const material = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          layers: { value: layers.texture },
          deepened: { value: DEEPENED },
        },
        vertexShader: `
          varying vec2 at;
          void main() {
            at = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }`,
        fragmentShader: `
          uniform sampler2D layers;
          uniform float deepened;
          varying vec2 at;
          void main() {
            vec4 sum = texture2D(layers, at);
            if (sum.a < 0.0001) discard;
            vec3 colour = sum.rgb / sum.a;
            // further from the grey of the same brightness
            float grey = dot(colour, vec3(0.2126, 0.7152, 0.0722));
            colour = max(mix(vec3(grey), colour, deepened), 0.0);
            gl_FragColor = vec4(colour, 1.0 - exp(-sum.a));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    [layers]
  )
  React.useEffect(() => () => material.dispose(), [material])
  // The picture is kept a while after the glass goes, as it does whenever parts are
  // looked for or a box is drawn across the view: made again, it would be made again at
  // full size. Freed after that, since there is a great deal of it.
  React.useEffect(() => {
    clearTimeout(freeing.get(layers))
    return () => {
      freeing.set(
        layers,
        setTimeout(() => layers.dispose(), GLASS_KEPT_MS)
      )
    }
  }, [layers])

  // whenever the view is drawn, by whoever draws it, the layers are added up first
  const addUp = React.useMemo(() => {
    const size = new THREE.Vector2()
    const cleared = new THREE.Color()
    return (
      renderer: THREE.WebGLRenderer,
      scene: THREE.Scene,
      camera: THREE.Camera
    ) => {
      renderer.getDrawingBufferSize(size)
      if (layers.width !== size.x || layers.height !== size.y)
        layers.setSize(size.x, size.y)
      const was = {
        target: renderer.getRenderTarget(),
        autoClear: renderer.autoClear,
        alpha: renderer.getClearAlpha(),
        background: scene.background,
        occasions: camera.layers.mask,
      }
      renderer.getClearColor(cleared)
      // it starts from nothing, which what was last drawn may have left it unable to do
      renderer.state.buffers.depth.setMask(true)
      renderer.state.buffers.color.setMask(true)
      renderer.setClearColor(0x000000, 0)
      renderer.autoClear = true
      scene.background = null
      camera.layers.mask = GLASS.mask | COVER.mask
      renderer.setRenderTarget(layers)
      renderer.render(scene, camera)
      renderer.setRenderTarget(was.target)
      camera.layers.mask = was.occasions
      scene.background = was.background
      renderer.autoClear = was.autoClear
      renderer.setClearColor(cleared, was.alpha)
    }
  }, [layers])

  return (
    <mesh
      geometry={SCREEN}
      material={material}
      frustumCulled={false}
      renderOrder={ORDER.glass}
      raycast={NOT_PICKED}
      onBeforeRender={addUp}
    />
  )
}

/** How long the glass's picture is kept once there is no glass to draw, ms. */
const GLASS_KEPT_MS = 10_000
/** When each picture of the glass is to be freed, while it is not drawn. */
const freeing = new WeakMap<THREE.WebGLRenderTarget, number>()

/** The picture the glass is added up in, made once for as long as the view is up. */
function useGlassLayers() {
  const layers = React.useMemo(
    () =>
      // wide enough numbers to add many layers up in, and as smooth at its edges as the view
      new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        samples: 4,
      }),
    []
  )
  React.useEffect(
    () => () => {
      clearTimeout(freeing.get(layers))
      layers.dispose()
    },
    [layers]
  )
  return layers
}

const cleared = new THREE.Color()

/**
 * Draws what is marked for an occasion into a picture that is not shown, as the camera
 * sees it, on nothing; and leaves all else as it was found.
 */
function drawOn(
  picture: THREE.WebGLRenderTarget,
  occasion: THREE.Layers,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera
) {
  const was = {
    target: renderer.getRenderTarget(),
    autoClear: renderer.autoClear,
    alpha: renderer.getClearAlpha(),
    background: scene.background,
    occasions: camera.layers.mask,
  }
  renderer.getClearColor(cleared)
  // it starts from nothing, which what was last drawn may have left it unable to do
  renderer.state.buffers.depth.setMask(true)
  renderer.state.buffers.color.setMask(true)
  renderer.setClearColor(0x000000, 0)
  renderer.autoClear = true
  scene.background = null
  camera.layers.mask = occasion.mask
  renderer.setRenderTarget(picture)
  renderer.render(scene, camera)
  renderer.setRenderTarget(was.target)
  camera.layers.mask = was.occasions
  scene.background = was.background
  renderer.autoClear = was.autoClear
  renderer.setClearColor(cleared, was.alpha)
}

/**
 * A hint of some of the parts, laid over the view: where each of them is, whatever is in
 * front of it. It is how the parts picked out together are shown: a box takes in what is
 * inside other parts as readily as what is not, and what it took would otherwise be
 * nowhere to be seen. And it is how the parts Claude is at work on are shown, for as long
 * as it is: more faintly, with a light going across them over and over.
 *
 * The parts are drawn on their own into a picture that is not shown, each all of one
 * colour that is no other's, the nearer in front of the further. Where the picture has a
 * part, the view is veiled in the selection's colour; where one colour gives way to
 * another, or to none, is the edge of a part as it is seen from here, and gets a line.
 */
function Hint({
  colors,
  occasion,
  order,
  how,
}: {
  colors: ThemeColors
  /** the occasion the parts are drawn on to be in the picture */
  occasion: THREE.Layers
  /** where among all that is drawn it is laid over the view */
  order: number
  how: typeof HINTED
}) {
  const invalidate = useThree((state) => state.invalidate)
  // Nothing goes across them for whoever has asked for less to move: they show evenly.
  const moving = React.useMemo(
    () =>
      how.glint > 0 &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [how]
  )
  const rate = rateWhen(useWatched(), moving ? GLINT.rate : 0)
  React.useEffect(() => {
    if (rate === 0) return
    const drawn = setInterval(() => invalidate(), 1000 / rate)
    return () => clearInterval(drawn)
  }, [rate, invalidate])

  const picture = React.useMemo(
    // as smooth at its edges as the view, which is what keeps the line smooth (and
    // drawn at no more than PASS_RATIO, which keeps it cheap: see passSize)
    () => new THREE.WebGLRenderTarget(1, 1, { samples: 4 }),
    []
  )
  const material = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          picture: { value: picture.texture },
          reach: { value: new THREE.Vector2() },
          veil: { value: new THREE.Color() },
          ink: { value: new THREE.Color(EDGE) },
          veiled: { value: how.veil },
          inked: { value: how.line },
          glint: { value: how.glint },
          dimmed: { value: how.dim },
          rimmed: { value: how.rim },
          // the way the light goes across, to a pixel, and how far along it is: none
          // and a quarter is no light going anywhere, and all of it lit a little
          going: { value: new THREE.Vector3(0, 0, 0.25) },
        },
        vertexShader: `
          varying vec2 at;
          void main() {
            at = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }`,
        fragmentShader: `
          uniform sampler2D picture;
          uniform vec2 reach;
          uniform vec3 veil;
          uniform vec3 ink;
          uniform float veiled;
          uniform float inked;
          uniform float glint;
          uniform float dimmed;
          uniform float rimmed;
          uniform vec3 going;
          varying vec2 at;
          float unlike(vec4 here, vec2 by) {
            return distance(here, texture2D(picture, at + by * reach));
          }
          void main() {
            vec4 here = texture2D(picture, at);
            // a line goes where a place is unlike what is round it, any way from it
            float edge = max(
              max(unlike(here, vec2(1.0, 0.0)), unlike(here, vec2(-1.0, 0.0))),
              max(unlike(here, vec2(0.0, 1.0)), unlike(here, vec2(0.0, -1.0))));
            edge = max(edge, max(
              max(unlike(here, vec2(0.7, 0.7)), unlike(here, vec2(-0.7, 0.7))),
              max(unlike(here, vec2(0.7, -0.7)), unlike(here, vec2(-0.7, -0.7)))));
            // where the light going across is, all of it shows the more
            float light = 0.5 + 0.5 * cos(6.2831853 * (dot(gl_FragCoord.xy, going.xy) - going.z));
            float beam = pow(light, 4.0);
            float lit = 1.0 + glint * beam;
            // a line that is light and not ink is lit over a wider stretch than the rest
            float lineLit = 1.0 + glint * mix(beam, pow(light, 2.0), rimmed);
            float line = smoothstep(0.02, 0.2, edge) * min(inked * lineLit, 1.0);
            float fill = here.a * min(veiled * lit, 1.0) * (1.0 - line);
            // and away from it, what is to be dimmed is: a shade over it instead
            float shade = here.a * dimmed * (1.0 - beam) * (1.0 - line) * (1.0 - fill);
            float alpha = line + fill + shade;
            if (alpha < 0.002) discard;
            gl_FragColor = vec4((mix(ink, veil, rimmed) * line + ink * shade + veil * fill) / alpha, alpha);
            #include <colorspace_fragment>
          }`,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    [picture, how]
  )
  React.useEffect(() => {
    material.uniforms.veil.value.copy(colors.picked)
  }, [material, colors.picked])
  // the lines of the parts take the same light, for as long as it goes across them
  const shared = moving && how.rim > 0
  React.useEffect(() => {
    if (!shared) return
    LIGHT.on.value = 1
    return () => {
      LIGHT.on.value = 0
    }
  }, [shared])
  React.useEffect(
    () => () => {
      picture.dispose()
      material.dispose()
    },
    [picture, material]
  )

  // whenever the view is drawn, by whoever draws it, the picture is drawn first
  const draw = React.useMemo(() => {
    const size = new THREE.Vector2()
    return (
      renderer: THREE.WebGLRenderer,
      scene: THREE.Scene,
      camera: THREE.Camera
    ) => {
      renderer.getDrawingBufferSize(size)
      const [wide, high] = passSize(size.x, size.y, renderer.getPixelRatio())
      if (picture.width !== wide || picture.height !== high)
        picture.setSize(wide, high)
      // half the line's width either side of an edge, as a share of the view's
      const half = (how.width * renderer.getPixelRatio()) / 2
      material.uniforms.reach.value.set(half / size.x, half / size.y)
      if (moving) {
        const lean = THREE.MathUtils.degToRad(GLINT.lean)
        const apart = GLINT.apart * renderer.getPixelRatio()
        material.uniforms.going.value.set(
          Math.cos(lean) / apart,
          -Math.sin(lean) / apart,
          (performance.now() / 1000 / GLINT.every) % 1
        )
        if (shared) LIGHT.going.value.copy(material.uniforms.going.value)
      }
      drawOn(picture, occasion, renderer, scene, camera)
    }
  }, [picture, material, occasion, how, moving, shared])

  return (
    <mesh
      geometry={SCREEN}
      material={material}
      frustumCulled={false}
      renderOrder={order}
      raycast={NOT_PICKED}
      // what goes across it is for whoever is at the view, not for a picture of it
      userData={{ passing: how.glint > 0 }}
      onBeforeRender={draw}
    />
  )
}

/**
 * The parts that have just come, shown coming: laid over the view as a hint of them is,
 * from a picture of where each of them is. They are all light to begin with, with a
 * line round each. Then a light goes across them, once, and behind it they are as they
 * are, but for what of it glitters there a moment longer; and the line goes out.
 */
function Arrival({
  arriving,
  colors,
  order,
}: {
  arriving: Arriving
  colors: ThemeColors
  /** where among all that is drawn it is laid over the view */
  order: number
}) {
  const invalidate = useThree((state) => state.invalidate)
  const lasts = arriving.lasts ?? ARRIVAL.lasts
  // The frame a model is first drawn in can be long in coming, with all of it to draw
  // anew: the light sets off when they are first drawn, and no sooner.
  const began = React.useRef<number | null>(null)
  // the view is drawn only when something changes: and this does, for as long as it lasts
  useFrame(() => {
    if (began.current === null || performance.now() - began.current < lasts)
      invalidate()
  })

  // where they stand, in the view's own frame: what the light has to get across
  const corners = React.useMemo(() => {
    const { min, max } = arriving.box
    return [min.x, max.x].flatMap((x) =>
      [min.y, max.y].flatMap((y) =>
        [min.z, max.z].map((z) => toWorld(new THREE.Vector3(x, y, z)))
      )
    )
  }, [arriving.box])
  const picture = React.useMemo(
    // as smooth at its edges as the view, which is what keeps the line smooth (and
    // drawn at no more than PASS_RATIO, which keeps it cheap: see passSize)
    () => new THREE.WebGLRenderTarget(1, 1, { samples: 4 }),
    []
  )
  const material = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          picture: { value: picture.texture },
          reach: { value: new THREE.Vector2() },
          light: { value: new THREE.Color() },
          // the line round them: light where the view is dark, and ink where it is not
          rim: { value: new THREE.Color() },
          // which way the light goes across them, and how far (see wayAcross)
          going: { value: new THREE.Vector3() },
          // How far across them its front has got, and how much of it all is left
          // (see lightAt). Which lot of the grains are lit, another each time, and how
          // big a grain is in the picture's own pixels.
          now: { value: new THREE.Vector4(0, 1, 0, ARRIVED.grain) },
        },
        vertexShader: `
          varying vec2 at;
          void main() {
            at = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }`,
        fragmentShader: `
          uniform sampler2D picture;
          uniform vec2 reach;
          uniform vec3 light;
          uniform vec3 rim;
          uniform vec3 going;
          uniform vec4 now;
          varying vec2 at;
          // the most there is of them at a place or next to it: less, behind another part
          float most;
          float unlike(vec4 here, vec2 by) {
            vec4 there = texture2D(picture, at + by * reach);
            most = max(most, there.a);
            return distance(here, there);
          }
          // a number for a place, from none to 1, that is nothing like its neighbours'
          float chance(vec2 place) {
            return fract(sin(dot(place, vec2(127.1, 311.7))) * 43758.5453);
          }
          void main() {
            float front = now.x;
            float left = now.y;
            float lot = now.z;
            float grain = now.w;
            vec4 here = texture2D(picture, at);
            most = here.a;
            // a line goes where a place is unlike what is round it, any way from it
            float edge = max(
              max(unlike(here, vec2(1.0, 0.0)), unlike(here, vec2(-1.0, 0.0))),
              max(unlike(here, vec2(0.0, 1.0)), unlike(here, vec2(0.0, -1.0))));
            edge = max(edge, max(
              max(unlike(here, vec2(0.7, 0.7)), unlike(here, vec2(-0.7, 0.7))),
              max(unlike(here, vec2(0.7, -0.7)), unlike(here, vec2(-0.7, -0.7)))));
            // how far behind the front of the light this place is: ahead of it, less
            // than nothing
            float behind = front - (dot(gl_FragCoord.xy, going.xy) - going.z);
            // ahead of the front the parts are all light, and behind it that goes out
            float veil = ${ARRIVED.veil} * (behind < 0.0 ? 1.0 : exp(-behind / ${ARRIVED.behind}));
            // the front itself is nothing but light
            veil = mix(veil, 1.0, exp(-behind * behind / ${ARRIVED.front * ARRIVED.front}));
            // and behind it, a little further than that, grains of it are lit: some
            // of them more than others
            float grains = smoothstep(${1 - ARRIVED.grains}, 1.0, chance(floor(gl_FragCoord.xy / grain) + lot * 17.0))
              * step(0.0, behind) * exp(-behind / ${ARRIVED.behind * 1.6});
            float line = smoothstep(0.02, 0.2, edge) * most * ${ARRIVED.line} * left;
            float fill = here.a * max(veil, grains) * left * (1.0 - line);
            float alpha = line + fill;
            if (alpha < 0.002) discard;
            gl_FragColor = vec4((rim * line + light * fill) / alpha, alpha);
            #include <colorspace_fragment>
          }`,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    [picture]
  )
  React.useEffect(() => {
    material.uniforms.light.value.copy(colors.picked)
    material.uniforms.rim.value.set(colors.dark ? colors.picked : EDGE)
  }, [material, colors])
  React.useEffect(
    () => () => {
      picture.dispose()
      material.dispose()
    },
    [picture, material]
  )

  // whenever the view is drawn, by whoever draws it, the picture is drawn first
  const draw = React.useMemo(() => {
    const size = new THREE.Vector2()
    const lean = THREE.MathUtils.degToRad(GLINT.lean)
    return (
      renderer: THREE.WebGLRenderer,
      scene: THREE.Scene,
      camera: THREE.Camera
    ) => {
      renderer.getDrawingBufferSize(size)
      const ratio = renderer.getPixelRatio()
      const [wide, high] = passSize(size.x, size.y, ratio)
      if (picture.width !== wide || picture.height !== high)
        picture.setSize(wide, high)
      // half the line's width either side of an edge, as a share of the view's
      const half = (ARRIVED.width * ratio) / 2
      material.uniforms.reach.value.set(half / size.x, half / size.y)
      began.current ??= performance.now()
      const since = performance.now() - began.current
      const { front, left } = lightAt(since / lasts)
      material.uniforms.now.value.set(
        front,
        left,
        Math.floor((since / 1000) * ARRIVED.rate),
        ARRIVED.grain * ratio
      )
      wayAcross(corners, camera, size, lean, material.uniforms.going.value)
      drawOn(picture, ARRIVING, renderer, scene, camera)
    }
  }, [picture, material, corners, lasts])

  return (
    <mesh
      geometry={SCREEN}
      material={material}
      frustumCulled={false}
      renderOrder={order}
      raycast={NOT_PICKED}
      // it is for whoever is at the view, not for a picture of it
      userData={{ passing: true }}
      onBeforeRender={draw}
    />
  )
}

/** The face a cut leaves on one part, on the plane of the cut. */
function CutFace({
  index,
  geometry,
  matrix,
  color,
  hovered,
  selected,
}: {
  /** its place among the parts whose cut faces are filled in */
  index: number
  geometry: THREE.BufferGeometry
  matrix: THREE.Matrix4
  color: THREE.Color
  hovered: boolean
  selected: boolean
}) {
  const made = React.useMemo(() => {
    // neighbours are told apart by which way their lines lean, and how close they are
    const lean = index % 2 === 0 ? 1 : -1
    const close = (index >> 1) % 2 === 0 ? 1 : 1.5
    const way = new THREE.Vector2(1, lean).normalize().multiplyScalar(close)
    const face = new THREE.MeshStandardMaterial({
      side: THREE.DoubleSide,
      metalness: 0.1,
      roughness: 0.62,
      stencilWrite: true,
      stencilFunc: THREE.NotEqualStencilFunc,
      stencilRef: 0,
      stencilFuncMask: COUNT,
    })
    face.onBeforeCompile = hatched(way)
    const clash = new THREE.MeshBasicMaterial({
      side: THREE.DoubleSide,
      stencilWrite: true,
      // an earlier part's cut face is here, and so is this part, drawn in a little
      stencilFunc: THREE.LessStencilFunc,
      stencilRef: TAKEN,
      stencilFuncMask: TAKEN | COUNT,
    })
    return {
      face,
      clash,
      // where the count is off nought is this part's cut face: marked, and the count cleared
      own: marking(OWN, COUNT, OWN | COUNT),
      // and once it has been looked for in the others, it is one of the earlier ones
      taken: marking(TAKEN, OWN | COUNT, 0xff),
    }
  }, [index])
  React.useEffect(
    () => () => {
      for (const material of Object.values(made)) material.dispose()
    },
    [made]
  )

  const layer = (step: number, material: THREE.Material) => (
    <mesh
      geometry={geometry}
      matrix={matrix}
      matrixAutoUpdate={false}
      renderOrder={cutOrder(index, step)}
      raycast={NOT_PICKED}
    >
      <primitive object={material} attach="material" />
    </mesh>
  )
  return (
    <>
      <mesh
        geometry={geometry}
        matrix={matrix}
        matrixAutoUpdate={false}
        renderOrder={cutOrder(index, STEP.face)}
        raycast={NOT_PICKED}
      >
        <primitive
          object={made.face}
          attach="material"
          color={color}
          emissive={WHITE}
          emissiveIntensity={
            selected ? GLOW.picked : hovered ? GLOW.hovered : 0
          }
        />
      </mesh>
      {layer(STEP.own, made.own)}
      <mesh
        geometry={geometry}
        matrix={matrix}
        matrixAutoUpdate={false}
        renderOrder={cutOrder(index, STEP.clash)}
        raycast={NOT_PICKED}
      >
        <primitive object={made.clash} attach="material" color={CLASH} />
      </mesh>
      {layer(STEP.taken, made.taken)}
    </>
  )
}

/**
 * The faces a cut leaves, one to each solid part it passes through, and the spacing of
 * the lines across them: kept about the same on the screen however near the model is,
 * in steps, so that they hold still while it is only turned.
 */
function CutFaces({
  section,
  reach,
  faces,
}: {
  section: Section
  reach: number
  faces: {
    key: string
    color: THREE.Color
    hovered: boolean
    selected: boolean
  }[]
}) {
  const matrix = React.useMemo(
    () =>
      new THREE.Matrix4().compose(
        new THREE.Vector3(...section.position),
        new THREE.Quaternion(...section.turn),
        ONE
      ),
    [section.position, section.turn]
  )
  // wide enough to cross the whole model wherever the cut is, and however it is pulled apart
  const geometry = React.useMemo(
    () => new THREE.PlaneGeometry(reach * 8, reach * 8),
    [reach]
  )
  React.useEffect(() => () => geometry.dispose(), [geometry])

  useFrame(({ camera, size }) => {
    const flat = camera as THREE.OrthographicCamera
    const lens = camera as THREE.PerspectiveCamera
    const perPixel = flat.isOrthographicCamera
      ? (flat.top - flat.bottom) / flat.zoom / size.height
      : (2 *
          Math.tan(THREE.MathUtils.degToRad(lens.fov) / 2) *
          camera.position.distanceTo(
            toWorld(new THREE.Vector3(...section.position))
          )) /
        size.height
    HATCH_GAP.value = 2 ** Math.round(Math.log2(perPixel * HATCH_PIXELS))
  })

  return faces.map((face, index) => (
    <CutFace
      key={face.key}
      index={index}
      geometry={geometry}
      matrix={matrix}
      color={face.color}
      hovered={face.hovered}
      selected={face.selected}
    />
  ))
}

function KeepoutBox({
  keepout,
  plane,
  colors,
}: {
  keepout: Keepout
  plane: THREE.Plane
  colors: ThemeColors
}) {
  const planes = React.useMemo(() => [plane], [plane])
  const size = keepout.max.map((v, i) => v - keepout.min[i]) as Vec3
  const center = keepout.max.map((v, i) => (v + keepout.min[i]) / 2) as Vec3
  const color = keepout.blocked ? colors.destructive : colors.muted
  return (
    <mesh position={center} renderOrder={ORDER.keepouts} raycast={() => {}}>
      <boxGeometry args={size} />
      <meshBasicMaterial
        color={color}
        transparent
        opacity={keepout.blocked ? 0.26 : 0.1}
        depthWrite={false}
        clippingPlanes={planes}
      />
      <Edges
        color={color}
        lineWidth={keepout.blocked ? 1.5 : 1}
        clippingPlanes={planes}
      />
    </mesh>
  )
}

/** Hides everything on one side of the section, by setting the plane every part clips against. */
function Cut({
  plane,
  section,
}: {
  plane: THREE.Plane
  section: Section | null
}) {
  const invalidate = useThree((state) => state.invalidate)
  React.useEffect(() => {
    if (!section) plane.set(NO_CLIP.normal, NO_CLIP.constant)
    else {
      const kept = new THREE.Vector3(
        0,
        0,
        section.flipped ? -1 : 1
      ).applyQuaternion(new THREE.Quaternion(...section.turn))
      plane.setFromNormalAndCoplanarPoint(
        toWorld(kept),
        toWorld(new THREE.Vector3(...section.position))
      )
    }
    invalidate()
  }, [section, plane, invalidate])
  return null
}

/**
 * Finding the part under the pointer. Glass is see-through for clicks too: what is
 * behind it is picked first, and the glass itself only when nothing else is there.
 */
function Picker({
  root,
  loaded,
  plane,
  onHover,
  onPick,
}: {
  root: React.RefObject<THREE.Group | null>
  loaded: LoadedModel
  plane: THREE.Plane
  /**
   * The pointer is over a part, or over none: and whether a key is held that a click
   * would pick out the part by itself with, and not the piece it is of.
   */
  onHover: (partId: string | null, alone: boolean) => void
  /**
   * A part was clicked, or nothing was: with Shift held, to add the part to what is
   * picked out, or take it back out; and clicked twice, or with Cmd held (Ctrl, off a
   * Mac), for the part by itself and not the piece it is of. With Shift held a click
   * is for the part by itself as it is, and it is the second of two that is for all of
   * the piece.
   */
  onPick: (selection: Selection | null, add: boolean, alone: boolean) => void
}) {
  const gl = useThree((state) => state.gl)
  const camera = useThree((state) => state.camera)
  const raycaster = useThree((state) => state.raycaster)

  React.useEffect(() => {
    const canvas = gl.domElement
    const pointer = new THREE.Vector2()
    let pressed: { x: number; y: number } | null = null
    /** where the pointer is, while it is over the view and pointing at it */
    let over: { clientX: number; clientY: number } | null = null
    // glass is not in the picture the way the rest is, but is there to be pointed at
    raycaster.layers.enable(1)

    /** A click with these held is for the part itself. */
    const alone = (event: MouseEvent | KeyboardEvent) =>
      event.shiftKey || (MAC ? event.metaKey : event.ctrlKey)

    const cast = (event: { clientX: number; clientY: number }) => {
      if (!root.current) return null
      const rect = canvas.getBoundingClientRect()
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1
      )
      raycaster.setFromCamera(pointer, camera)
      const meshes: THREE.Object3D[] = []
      // (what is not drawn is not there to be clicked: a part still to be shown coming)
      root.current.traverseVisible((object) => {
        if ((object as THREE.Mesh).isMesh && object.userData.partId)
          meshes.push(object)
      })
      const hits = raycaster
        .intersectObjects(meshes, false)
        // what the section has cut away is not there to be clicked
        .filter((hit) => plane.distanceToPoint(hit.point) >= 0)
      return hits.find((hit) => !hit.object.userData.glass) ?? hits[0] ?? null
    }

    const describe = (hit: THREE.Intersection): PartRef | null => {
      const part = loaded.parts.find(
        (p) => p.part.id === hit.object.userData.partId
      )
      if (!part) return null
      const skin = part.skins[hit.object.userData.skin as number]
      // out of the exploded, on-screen position and back to where the part really sits
      const point = hit.object
        .worldToLocal(hit.point.clone())
        .applyMatrix4(part.home)
      const normal =
        hit.face?.normal.clone().transformDirection(part.home) ?? null
      const round = (v: THREE.Vector3): Vec3 =>
        [v.x, v.y, v.z].map((n) => Math.round(n * 100) / 100) as Vec3
      return {
        id: part.part.id,
        label: part.part.label,
        point: round(point),
        normal: normal && round(normal),
        // (a part made of a mesh is all one face, as far as its file says)
        face:
          hit.faceIndex == null || part.part.mesh
            ? null
            : (skin?.faceOf[hit.faceIndex] ?? null),
      }
    }

    const down = (event: PointerEvent) => {
      pressed = { x: event.clientX, y: event.clientY }
    }
    const point = (event: MouseEvent | KeyboardEvent) => {
      const hit = over && cast(over)
      onHover(
        (hit?.object.userData.partId as string | undefined) ?? null,
        alone(event)
      )
    }
    const move = (event: PointerEvent) => {
      // turning the view, drawing a box across it, or dragging the section's handle:
      // not pointing at a part
      if (event.buttons !== 0 || bridge.handling) return
      over = { clientX: event.clientX, clientY: event.clientY }
      point(event)
    }
    const leave = () => {
      over = null
      onHover(null, false)
    }
    // one of those keys goes down or comes up while the pointer rests on a part: what
    // is lit up under it is what a click would now pick out
    const key = (event: KeyboardEvent) => {
      if (over && ["Shift", "Meta", "Control"].includes(event.key)) point(event)
    }
    const click = (event: MouseEvent) => {
      // the end of a drag is not a click
      if (
        bridge.handling ||
        (pressed &&
          Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) >
            DRAG_FROM)
      )
        return
      const hit = cast(event)
      const part = hit && describe(hit)
      onPick(
        part ? { part, at: { x: event.clientX, y: event.clientY } } : null,
        event.shiftKey,
        event.shiftKey ? event.detail < 2 : event.detail > 1 || alone(event)
      )
    }

    canvas.addEventListener("pointerdown", down)
    canvas.addEventListener("pointermove", move)
    canvas.addEventListener("pointerleave", leave)
    canvas.addEventListener("click", click)
    window.addEventListener("keydown", key)
    window.addEventListener("keyup", key)
    // what the camera turns about, where it is to turn about the place pointed at
    bridge.under = (clientX, clientY) =>
      cast({ clientX, clientY })?.point.clone() ?? null
    return () => {
      bridge.under = null
      canvas.removeEventListener("pointerdown", down)
      canvas.removeEventListener("pointermove", move)
      canvas.removeEventListener("pointerleave", leave)
      canvas.removeEventListener("click", click)
      window.removeEventListener("keydown", key)
      window.removeEventListener("keyup", key)
    }
  }, [gl, camera, raycaster, root, loaded, plane, onHover, onPick])

  return null
}

/**
 * The lights the model is drawn with but in Render, which go round with the camera (see
 * light.ts). `around` is all there is to see, in the model's frame.
 */
export function Lights({ around }: { around: THREE.Box3 }) {
  const { lights, follow } = React.useMemo(() => lighting(), [])
  const middle = React.useMemo(
    () => toWorld(around.getCenter(new THREE.Vector3())),
    [around]
  )
  useFrame(({ camera }) => follow(camera, middle))
  return lights.map((light) => <primitive key={light.uuid} object={light} />)
}

/**
 * Render's lights, which stay where they are as the camera goes round: a sun to one side,
 * a fainter light from the other, and the sky.
 */
function RenderLights() {
  return (
    <>
      <hemisphereLight layers={EVERY} args={["#ffffff", "#7d828c", 0.15]} />
      <directionalLight
        layers={EVERY}
        position={[180, 320, 220]}
        intensity={0.8}
      />
      <directionalLight
        layers={EVERY}
        position={[-240, 160, -180]}
        intensity={0.15}
      />
    </>
  )
}

/** Render's light from under the model, as strong as where the camera is makes it (see light.ts). */
function Underlight() {
  const light = React.useRef<THREE.DirectionalLight>(null)
  useFrame(({ camera }) => {
    if (light.current) light.current.intensity = underlit(camera)
  })
  return (
    <directionalLight
      ref={light}
      layers={EVERY}
      position={UNDER_FROM}
      intensity={0}
    />
  )
}

/**
 * The view is only redrawn when something asks for it. Most changes ask by themselves;
 * a part being taken out of the scene does not, so every change of view asks here.
 */
function Redraw({ on }: { on: unknown }) {
  const invalidate = useThree((state) => state.invalidate)
  React.useEffect(() => {
    invalidate()
  }, [on, invalidate])
  return null
}

/**
 * The project's own tools move the parts between one frame and the next, and say so
 * nowhere React hears of (see lib/custom-tools/host): each time they do, the view is
 * drawn again, and every part takes its place as it is drawn.
 */
function Posing() {
  const invalidate = useThree((state) => state.invalidate)
  React.useEffect(() => onPosed(() => invalidate()), [invalidate])
  return null
}

/**
 * How many frames the view is brought on by, at a twentieth of a second each, before a
 * picture is taken of it while it is out of sight: enough for what eases into its place
 * as it is drawn to be all but there (see PartModel).
 */
const CATCHING_UP = 12

/**
 * Lets the rest of the window take a picture of the view: even while it is out of sight
 * (`covered`), when it is not drawn, and is brought up to date first.
 */
function Camera({ covered }: { covered: boolean }) {
  const gl = useThree((state) => state.gl)
  const scene = useThree((state) => state.scene)
  const camera = useThree((state) => state.camera)
  const invalidate = useThree((state) => state.invalidate)
  const get = useThree((state) => state.get)
  React.useEffect(() => {
    bridge.screenshot = () => {
      // what has changed since it was last drawn has not yet been put where it goes:
      // parts that have come, and where those that moved are to be
      if (covered)
        for (let frame = 0; frame < CATCHING_UP; frame++)
          advance(get().clock.elapsedTime + 0.05, false, get())
      // The picture is of the model, as it is: not of what only goes across it while
      // Claude is at work, which is who the picture is for.
      // Nor of what the app is still showing of it a piece at a time: the parts whose
      // turn has not come are in the picture, and are out of sight again after it.
      // (So a first model that is still coming up from the ground is all there in
      // it: it is only the sketch of it that is not, and that is left out.)
      const passing: THREE.Object3D[] = []
      const toCome: THREE.Object3D[] = []
      scene.traverse((object) => {
        if (object.userData.passing && object.visible) passing.push(object)
        if (object.userData.toCome && !object.visible) toCome.push(object)
      })
      for (const object of passing) object.visible = false
      for (const object of toCome) object.visible = true
      const lit = LIGHT.on.value
      LIGHT.on.value = 0
      gl.render(scene, camera)
      LIGHT.on.value = lit
      for (const object of passing) object.visible = true
      for (const object of toCome) object.visible = false
      invalidate()
      const source = gl.domElement
      // as large as an image needs to be for Claude to read it, and no larger
      const scale = Math.min(1, 1568 / Math.max(source.width, source.height))
      const canvas = document.createElement("canvas")
      canvas.width = Math.round(source.width * scale)
      canvas.height = Math.round(source.height * scale)
      const context = canvas.getContext("2d")
      if (!context) throw new Error("Could not read the viewport.")
      // the view is drawn over the window's background, so the picture needs it too
      context.fillStyle = getComputedStyle(
        document.getElementById("root")!.firstElementChild!
      ).backgroundColor
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(source, 0, 0, canvas.width, canvas.height)
      return {
        data: canvas.toDataURL("image/jpeg", 0.85).split(",")[1],
        mimeType: "image/jpeg",
      }
    }
    return () => {
      bridge.screenshot = null
    }
  }, [gl, scene, camera, invalidate, get, covered])
  return null
}

export function Scene({
  loaded,
  reference = null,
  projectId,
  view,
  through,
  selectedId,
  selectedWith,
  several,
  changing,
  arriving = null,
  yet = NOT_HINTED,
  shaping = null,
  onOpened = NOT_OPENED,
  touring = false,
  onToured,
  grounded = false,
  reading = false,
  covered = false,
  sweep,
  hoveredId,
  hoveredWith,
  seeking,
  found,
  plain,
  notes,
  colours,
  materials = NO_MATERIALS,
  homeKey,
  refit,
  onPick,
  onSweep,
  onTake,
  onHover,
  onShow,
  onSection,
}: {
  loaded: LoadedModel
  /**
   * The reference scene the model is set in, to be seen beside things of a known size:
   * null while it is set in none.
   */
  reference?: LoadedReference | null
  projectId: string
  view: View
  /**
   * What is on show of the model, where it stands: what a cut is chosen through the
   * middle of, and the section's handle keeps to.
   */
  through: THREE.Box3
  /** what has been said of parts and not yet sent */
  notes: Note[]
  /** the colours the user has given parts, by part */
  colours: Record<string, string>
  /** the materials the user has given parts, by part: how Render draws them */
  materials?: Record<string, PartMaterial>
  selectedId: string | null
  /**
   * The part picked out with the rest of its piece, where it is the piece that is
   * picked out: all of them are drawn as picked out, and what goes with that is shown
   * on the one that was clicked. Just that part, where it was picked out by itself.
   */
  selectedWith: string[]
  /** the parts picked out together, with a box or with Shift: hinted at through the rest */
  several: string[]
  /** the parts Claude is at work on: hinted at likewise, with a light going across them */
  changing: string[]
  /**
   * The parts Claude has just made, which the model had none of before: shown coming,
   * for a moment (see arriving.ts). Null once they have, and while there are none.
   */
  arriving?: Arriving | null
  /**
   * The parts Claude has made that are still to be shown coming, a piece at a time (see
   * following.ts): until its turn each is out of sight.
   */
  yet?: string[]
  /**
   * The first model a project has is being made, or has just come: a box stands on the
   * ground for it, drawn by its edges, and the model comes up in it once there is the
   * box it fills (see ShapingBox), which is when `onOpened` is called. Null otherwise.
   */
  shaping?: { model: THREE.Box3 | null } | null
  onOpened?: () => void
  /**
   * What an agent has just made is being shown, or has just been: the camera goes
   * round it by itself meanwhile, or stands back from it while the agent is still at
   * it, or comes round home, and says when it is there, or comes to a stand (see the
   * Rig).
   */
  touring?: "round" | "watch" | "home" | "rest" | false
  onToured?: () => void
  /**
   * The agent that made the first model the project has is still at it, or the camera
   * has yet to come home from the showing of it: the ground it was made on is there
   * until then, whether or not the ground is asked for.
   */
  grounded?: boolean
  /**
   * They are the whole model, which Claude is looking over. The light is plainer to see,
   * the camera goes slowly round the model, and the view is not the hand's to move or
   * to pick from until it is through.
   */
  reading?: boolean
  /**
   * It is out of sight, under something else that has the view's place: it is not drawn
   * meanwhile, whatever in it moves by itself, and is drawn as it is once it is back.
   */
  covered?: boolean
  /** what a box being drawn across the view takes in so far; null while none is drawn */
  sweep: string[] | null
  hoveredId: string | null
  /**
   * What is lit up for the part under the pointer: in the view, what a click there
   * would pick out, which is all of its piece, or just the part while Shift or Cmd is
   * held; in the list of parts, the one part.
   */
  hoveredWith: string[]
  /** a part is being looked for by name: the one lit up is shown through all the rest */
  seeking: boolean
  /**
   * What has been found, while parts and groups are looked for by name from the view;
   * null while none are. All of the model is on show to be looked through, see-through
   * but for what was found: that is drawn as what is picked out is, each thing with its
   * name beside it.
   */
  found: Finds | null
  /** the part picked out is to be seen in its own colour: one is being chosen for it */
  plain: boolean
  /** changes when the camera should go back to its home view */
  homeKey: string
  /** changes when the model's own tools change what is on show (see Rig) */
  refit: string
  onPick: (selection: Selection | null, add: boolean, alone: boolean) => void
  /** a box is being drawn across the view, and takes these in so far; null once it is not */
  onSweep: (partIds: string[] | null, add: boolean) => void
  /** the box was let go, having taken these in */
  onTake: (partIds: string[], add: boolean) => void
  onHover: (partId: string | null, alone: boolean) => void
  /** the name beside something found was pressed: it is to be shown on its own */
  onShow: (thing: Found) => void
  /** the section's handle was dragged */
  onSection: (moved: { position: Vec3; turn: Turn }) => void
}) {
  const colors = useThemeColors()
  const glassLayers = useGlassLayers()
  const root = React.useRef<THREE.Group>(null)
  const plane = React.useMemo(
    () => new THREE.Plane(NO_CLIP.normal.clone(), NO_CLIP.constant),
    []
  )
  // how far up a first model has been laid down, as it comes (see ShapingBox): the
  // sketch of it is there up to this, and all of it while none is coming
  const laid = React.useMemo(
    () => new THREE.Plane(NO_CLIP.normal.clone(), NO_CLIP.constant),
    []
  )
  const radius = loaded.box.getSize(new THREE.Vector3()).length() / 2
  // the section's handle stands on the cut nearest the middle of what is on show, and
  // is as big as that
  const handleTo = React.useMemo(
    () => ({
      middle: through.getCenter(new THREE.Vector3()).toArray(),
      reach: through.getSize(new THREE.Vector3()).length() / 2,
    }),
    [through]
  )
  const explode = view.exploded ? view.spread : 0
  // what is on show of the model, out of all of it: what the camera frames and keeps
  // to, as it turns and zooms. All of it, where none of it is.
  const { hidden, only } = view
  const shownBox = React.useMemo(() => {
    const box = new THREE.Box3()
    for (const part of loaded.parts)
      if (isOnShow(part, { hidden, only }))
        box.union(part.box.clone().applyMatrix4(part.home))
    return box.isEmpty() ? loaded.box : box
  }, [loaded, hidden, only])
  // all there is to see, which is what the camera frames: that, or the model with
  // whatever it is set in (all of it, which stands where it does whatever is on show)
  const stage = React.useMemo(
    () => (reference ? setIn(reference, loaded.box) : shownBox),
    [reference, loaded.box, shownBox]
  )
  // The ground a first model is made on, which is there with none asked for: under the
  // empty stage, under the box the model comes up in, and for as long after as the
  // agent is at it. When that is over it goes by degrees, and is there until it has.
  const stands = loaded.standIn === true || shaping !== null || grounded
  const [stood, setStood] = React.useState(stands)
  const [leaving, setLeaving] = React.useState(false)
  if (stood !== stands) {
    setStood(stands)
    setLeaving(!stands)
  }
  React.useEffect(() => {
    if (!leaving) return
    const gone = setTimeout(() => setLeaving(false), GOING + GROUND_LATE)
    return () => clearTimeout(gone)
  }, [leaving])
  // and the ground that stands on, which the camera keeps above: lower, with the model
  // pulled apart, by as far as the scene goes down under it
  const ground = React.useMemo(
    () =>
      reference ? groundOf(reference, loaded.box, loaded.parts, explode) : null,
    [reference, loaded, explode]
  )
  // What is lit as picked out: the one part or piece, or the several; or, while parts
  // are looked for by name, what was found; or, while a box is being drawn across the
  // view, what it takes in so far.
  const sweeping = sweep !== null
  const finding = found !== null
  const lit = React.useMemo(
    () =>
      new Set(
        sweep ?? found?.parts ?? (several.length > 0 ? several : selectedWith)
      ),
    [sweep, found, several, selectedWith]
  )
  const under = React.useMemo(() => new Set(hoveredWith), [hoveredWith])
  const picked = React.useMemo(() => new Set(selectedWith), [selectedWith])
  const toCome = React.useMemo(() => new Set(yet), [yet])
  const named = React.useMemo(
    () => (found ? namesOf(loaded, found.things) : NOT_NAMED),
    [loaded, found]
  )
  /** The names of what was found, by the part that carries each. */
  const carried = React.useMemo(() => {
    const by = new Map<string, Named[]>()
    for (const name of named)
      by.set(name.on, [...(by.get(name.on) ?? []), name])
    return by
  }, [named])
  /** What has been said of each part and is shown on it, by part. */
  const noted = React.useMemo(() => {
    const by = new Map<string, Note[]>()
    for (const note of notes)
      if (!note.part.board)
        by.set(note.part.id, [...(by.get(note.part.id) ?? []), note])
    return by
  }, [notes])
  const looks = loaded.parts.map((part): ReturnType<typeof appearance> => {
    // looked for by name, a part is looked for in all of the model: what the view was
    // cut down to is on show again meanwhile, and what was put out of sight
    const seen = finding
      ? { ...appearance(part, view), shown: true }
      : appearance(part, view)
    // While a part is looked for, it alone is solid and all the rest is see-through,
    // whatever the shading: it is found wherever it is, inside another part or behind.
    // It is the same while a box is drawn: what it takes in so far is seen through all
    // the rest, since it takes in what is inside other parts as readily as what is not.
    if (seeking)
      return { ...seen, look: part.part.id === hoveredId ? "solid" : "glass" }
    // And while parts are looked for by name from the view: what is found is solid,
    // and seen through all the rest wherever it is.
    if (sweeping || finding)
      return { ...seen, look: lit.has(part.part.id) ? "solid" : "glass" }
    return seen
  })
  // Once the box is let go the model is drawn as it was, and the parts picked out
  // together are hinted at through whatever of it is in front of them (see Hint).
  const hinted = seeking || sweeping ? NOT_HINTED : several
  // And so are the parts Claude is at work on, those of them that are there to be seen.
  const changed = seeking || sweeping ? NOT_HINTED : changing
  // And the parts it has just made are shown coming, those that are there to be seen.
  const come =
    arriving && !seeking && !sweeping && !finding ? arriving.parts : NOT_HINTED
  // (each part's place among each of these, looked up and not searched for, part by part)
  const hintedAt = React.useMemo(() => placesOf(hinted), [hinted])
  const changedAt = React.useMemo(() => placesOf(changed), [changed])
  const comeAt = React.useMemo(() => placesOf(come), [come])
  const anyChanged = loaded.parts.some(
    (part, index) => looks[index].shown && changedAt.has(part.part.id)
  )
  const anyCome = loaded.parts.some(
    (part, index) => looks[index].shown && comeAt.has(part.part.id)
  )
  /** Picked out, and drawn in the selection's colour for it. */
  const filled = (id: string) =>
    lit.has(id) && !(plain && !sweeping && picked.has(id))
  const anyGlass = looks.some(({ shown, look }) => shown && look === "glass")
  // The parts a cut leaves a face on: the solid ones, drawn as such, whose bounds cross
  // the section plane (plus any posed by a custom tool). Skipping parts wholly on one
  // side of the cut avoids hundreds of empty stencil/cap passes per frame. Each has its
  // place among them, which is the order their cut faces are drawn in.
  const sectionPlane = React.useMemo(() => {
    if (!view.section) return null
    const normal = new THREE.Vector3(
      0,
      0,
      view.section.flipped ? -1 : 1
    ).applyQuaternion(new THREE.Quaternion(...view.section.turn))
    return new THREE.Plane().setFromNormalAndCoplanarPoint(
      normal,
      new THREE.Vector3(...view.section.position)
    )
  }, [view.section])
  const cuts = React.useMemo(() => {
    if (!sectionPlane) return loaded.parts.map(() => false)
    const box = new THREE.Box3()
    const shift = new THREE.Vector3()
    return loaded.parts.map((part, index) => {
      if (!part.solid || !looks[index].shown || looks[index].look !== "solid")
        return false
      if (posed(part.part.id)) return true
      box.copy(part.box).applyMatrix4(part.home)
      if (explode !== 0) {
        shift.copy(part.away).multiplyScalar(explode)
        box.translate(shift)
      }
      box.expandByScalar(0.1)
      return sectionPlane.intersectsBox(box)
    })
  }, [sectionPlane, loaded.parts, looks, explode])
  const places: (number | null)[] = []
  let counted = 0
  for (const cut of cuts) places.push(cut ? counted++ : null)
  const shadowDirty = React.useMemo(
    () =>
      `${loaded.parts.length}:${hidden.join(",")}:${only ? `${only.kind}:${"ids" in only ? only.ids.join(",") : ""}` : ""}:${explode}:${view.section ? `${view.section.position.join(",")}:${view.section.turn.join(",")}:${view.section.flipped}` : ""}`,
    [loaded, hidden, only, explode, view.section]
  )
  // a click on nothing puts the section's handle away, as well as what was picked out
  const handle = React.useRef<HandleControls>(null)
  const pick = React.useCallback(
    (selection: Selection | null, add: boolean, alone: boolean) => {
      if (!selection) handle.current?.putAway()
      onPick(selection, add, alone)
    },
    [onPick]
  )

  // In Render the model stands on a floor, which takes its shadow: as low as the lowest
  // of what is on show, as it is pulled apart.
  const rendering = view.mode === "render"
  const floor = React.useMemo(() => {
    if (!rendering) return null
    const box = new THREE.Box3()
    const one = new THREE.Box3()
    for (const part of loaded.parts) {
      if (!isOnShow(part, { hidden, only })) continue
      one.copy(part.box).applyMatrix4(part.home)
      one.translate(part.away.clone().multiplyScalar(explode))
      box.union(one)
    }
    if (box.isEmpty()) return null
    const size = box.getSize(new THREE.Vector3())
    const across = Math.max(size.x, size.y, size.z)
    return {
      // a hair under the lowest of it, so that what stands on the floor is not cut by it
      at: box.min.z - across * 0.002,
      middle: box.getCenter(new THREE.Vector3()),
      across: across * 3,
      reach: Math.max(size.z, across * 0.25),
    }
  }, [rendering, loaded, hidden, only, explode])

  return (
    <Canvas
      className={hoveredId && !sweeping ? "cursor-pointer" : undefined}
      // (the view says of itself that the pointer is its own: that has to be unsaid)
      style={reading ? { pointerEvents: "none" } : undefined}
      frameloop={covered ? "never" : "demand"}
      // Keep to the view's size as it changes, not once it has stopped changing. Left
      // alone, the canvas waits for a pause whenever it is not the window that is
      // resized, and so would lag behind the conversation's edge as that is dragged.
      resize={{ debounce: 0 }}
      camera={{
        fov: FOV,
        // drawn from just in front of the nearest the camera gets, to past the furthest
        near: (radius * REACH.nearest) / 4,
        far: radius * REACH.furthest * 2,
        position: [radius * 3, radius * 3, radius * 3],
      }}
      dpr={[1, 2]}
      // the number each pixel counts in, for filling in what a cut leaves (see COUNT)
      gl={{ antialias: true, alpha: true, stencil: true }}
      onCreated={({ gl }) => {
        gl.localClippingEnabled = true
      }}
    >
      {/* In Render the studio lights it, all round, with a few lights that stay where
          they are: enough of them for a model's shape to read. */}
      {rendering && <RenderLights />}
      {rendering && <Studio />}
      {rendering && !reference && floor && (
        <Floor {...floor} dirty={shadowDirty} />
      )}
      {anyGlass && <Glass layers={glassLayers} />}
      {hinted.length > 0 && (
        <Hint colors={colors} occasion={HINT} order={ORDER.hint} how={HINTED} />
      )}
      {anyChanged && (
        <Hint
          colors={colors}
          occasion={CHANGING}
          order={ORDER.changing}
          how={reading ? READ : CHANGED}
        />
      )}
      {arriving && anyCome && (
        <Arrival
          // (others that come while these are coming begin again, from the beginning)
          key={arriving.at}
          arriving={arriving}
          colors={colors}
          order={ORDER.arriving}
        />
      )}
      <Rig
        box={stage}
        homeKey={homeKey}
        refit={refit}
        circling={reading}
        idling={loaded.standIn === true}
        touring={touring}
        onToured={onToured}
        around={reference?.scene.id ?? null}
        // (with the figure of a person in it, there is more of a scene to take in)
        more={reference && hasFigure(reference.scene) ? "a figure" : null}
        ground={ground}
      />
      {/* after the camera has been moved for the frame: they go by where that is */}
      {rendering ? <Underlight /> : <Lights around={stage} />}
      {named.length > 0 && <FoundTags named={named} onShow={onShow} />}
      <Cut plane={plane} section={view.section} />
      <Picker
        root={root}
        loaded={loaded}
        plane={plane}
        onHover={onHover}
        onPick={pick}
      />
      <Marquee
        root={root}
        plane={plane}
        cut={view.section !== null}
        onSweep={onSweep}
        onTake={onTake}
      />
      <Camera covered={covered} />
      <Posing />
      <Redraw on={view} />
      <Redraw on={changed} />
      <Redraw on={arriving} />
      <Redraw on={yet} />
      <Redraw on={shaping} />
      <Redraw on={found} />
      <Redraw on={reference} />
      <Redraw on={covered} />
      <Redraw on={leaving} />
      <group ref={root} rotation={MODEL_TO_WORLD}>
        {/* set in a scene, the ground is the one the scene stands on: the floor a
            table is on, and not the table's top */}
        {reference ? (
          <Reference
            loaded={reference}
            model={loaded.box}
            parts={loaded.parts}
            explode={explode}
            colors={colors}
            occasion={SCENE}
            order={ORDER.scene}
            cover={anyGlass ? COVER : null}
          >
            {view.grid && <Ground colors={colors} order={ORDER.ground} />}
          </Reference>
        ) : (
          // (with no model yet, the ground is all there is to show: and the first one
          // comes up on it, and is made on it, before it goes. That ground is its
          // squares alone: the axes are for a model that is there to be measured by.)
          (view.grid || stands || leaving) && (
            <Ground
              colors={colors}
              order={ORDER.ground}
              lasting={view.grid || stands ? null : GOING}
              bare={stands || leaving}
            />
          )
        )}
        {shaping && (
          <ShapingBox
            model={shaping.model}
            colour={colors.foreground}
            order={ORDER.shaping}
            laid={laid}
            onOpened={onOpened}
          />
        )}
        {loaded.parts.map((part, index) => {
          const { shown, look } = looks[index]
          if (!shown) return null
          const id = part.part.id
          // What goes with the part, given only where there is some: anything given,
          // even nothing, is new at every drawing, and the part would be drawn again
          // with all the others at every move of the pointer.
          const marked = selectedId === id && !sweeping
          const notesOn = noted.get(id)
          const names = carried.get(id)
          return (
            <PartModel
              key={id}
              loaded={part}
              look={look}
              cover={anyGlass}
              cut={places[index]}
              hovered={!seeking && !sweeping && under.has(id)}
              selected={seeking ? hoveredId === id : lit.has(id)}
              hint={hintedAt.get(id) ?? null}
              changing={changedAt.get(id) ?? null}
              arriving={comeAt.get(id) ?? null}
              shades={anyCome && !comeAt.has(id)}
              yet={toCome.has(id)}
              plain={plain && !seeking && !sweeping && picked.has(id)}
              explode={explode}
              plane={plane}
              laid={laid}
              colors={colors}
              colour={colours[id] ?? null}
              material={materials[id] ?? null}
            >
              {marked || notesOn || names ? (
                <>
                  {marked && (
                    <PartMarks
                      loaded={part}
                      model={loaded.model}
                      projectId={projectId}
                      onPick={onPick}
                    />
                  )}
                  {notesOn?.map((note) => (
                    <NoteMark key={note.id} loaded={part} note={note} />
                  ))}
                  {names?.map(({ key, at }) => (
                    <Place key={key} name={key} at={at} />
                  ))}
                </>
              ) : undefined}
            </PartModel>
          )
        })}
        {/* keep-outs mark where things sit assembled; pulled apart they'd mislead */}
        {(!view.only || view.only.kind === "keepouts") &&
          !view.exploded &&
          loaded.model.keepouts.map((keepout) => (
            <KeepoutBox
              key={keepout.id}
              keepout={keepout}
              plane={plane}
              colors={colors}
            />
          ))}
        {view.section && (
          <CutFaces
            section={view.section}
            reach={radius}
            faces={loaded.parts.flatMap((part, index) =>
              cuts[index]
                ? [
                    {
                      key: part.part.id,
                      // a little lighter than the part: what a cut shows is not its
                      // outside. Picked out, it is the selection's colour as the part is.
                      color: filled(part.part.id)
                        ? colors.picked
                        : skinColour(
                            part,
                            part.skins[0],
                            colors.dark,
                            colours[part.part.id]
                          ).lerp(WHITE, 0.14),
                      hovered: !sweeping && under.has(part.part.id),
                      selected: filled(part.part.id),
                    },
                  ]
                : []
            )}
          />
        )}
        {view.section && (
          <SectionHandle
            ref={handle}
            section={view.section}
            middle={handleTo.middle}
            reach={handleTo.reach}
            colors={colors}
            onChange={onSection}
          />
        )}
      </group>
    </Canvas>
  )
}
