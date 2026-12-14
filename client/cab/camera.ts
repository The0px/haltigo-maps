import { Vector3, Mesh, type Group, type PerspectiveCamera, type MeshBasicMaterial } from 'three'

const up = new Vector3(0, 1, 0)

// Turning around the pitched sightline banks the horizon at the side
// windows. Pan around gravity, then tilt around the new right axis.
export function orientCamera(camera: PerspectiveCamera, yaw: number, tilt: number) {
  camera.rotateOnWorldAxis(up, yaw)
  camera.rotateX(tilt)
}

export function dispose(group: Group | Mesh, surfaces: MeshBasicMaterial) {
  group.removeFromParent()
  const cleaned = new Set<MeshBasicMaterial>()
  group.traverse((object) => {
    if (object instanceof Mesh) {
      object.geometry.dispose()
      if (object.material !== surfaces && !cleaned.has(object.material)) {
        cleaned.add(object.material)
        if (object.material.map !== surfaces.map) object.material.map?.dispose()
        object.material.dispose()
      }
    }
  })
}
