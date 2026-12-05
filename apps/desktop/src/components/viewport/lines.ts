// How the lines of a curved face's outline are drawn: in the view, a circuit board's 3D,
// and a shared model's page (src/web/share-viewer.ts).

/**
 * Makes a line be drawn only where the surface it lies in turns away from the eye: where,
 * of the two triangles that meet at it, one faces the eye and the other does not.
 */
export function onlyWhereItTurns(shader: { vertexShader: string }) {
  shader.vertexShader = shader.vertexShader
    .replace(
      "attribute vec3 instanceEnd;",
      "attribute vec3 instanceEnd;\nattribute vec3 wayA;\nattribute vec3 wayB;"
    )
    .replace(
      "#include <fog_vertex>",
      `#include <fog_vertex>
      vec3 middle = (modelViewMatrix * vec4(0.5 * (instanceStart + instanceEnd), 1.0)).xyz;
      // in a flat view the eye is straight out of the screen, wherever the line is
      vec3 toEye = projectionMatrix[2][3] == 0.0 ? vec3(0.0, 0.0, 1.0) : -middle;
      if (dot(normalMatrix * wayA, toEye) * dot(normalMatrix * wayB, toEye) > 0.0)
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`
    )
}
