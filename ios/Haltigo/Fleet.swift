import MetalKit

struct Model: Decodable {
    let count: Int
    let unit, bend, height: Double
    let first, vertices: Int
    var length: Double { unit * Double(count) }

    // The highest end of the articulated vehicle, in screen points above
    // its centre. Include the roof and the outside of the bend.
    func clearance(_ poses: [SIMD4<Float>], scale: Double, tilt: Double) -> Double {
        var reach = 0.0
        for i in stride(from: 0, to: poses.count, by: 2) {
            let p = poses[i]
            reach = max(reach, Double(p.y) + abs(Double(p.w)) * unit * 0.5 + abs(Double(p.z)) * 1.65)
        }
        return max(0, scale * (reach * cos(tilt) + height * sin(tilt)))
    }

    // Each car pivots around the same coupling as its neighbour. The centre
    // of an even consist is its middle joint, not the centre of either car.
    func poses(at pose: VehiclePosition, bearing: Double, scale: Double) -> [SIMD4<Float>]? {
        guard (1...7).contains(count), let heading = pose.heading() else { return nil }
        let middle = Double(count - 1) / 2
        let mid = Int(middle)
        let sample = unit * min(scale, max(1.35, 122 / (unit * Double(max(2, count)))))
        var directions = (0..<count).map { car -> Double in
            let angle = pose.heading((Double(car) - middle) * sample, span: 0.35 * sample) ?? heading
            return angle - bearing
        }
        let arm = unit / 2
        func vector(_ degrees: Double) -> SIMD2<Double> {
            let r = degrees * .pi / 180
            return SIMD2(sin(r), cos(r))
        }
        func part(_ p: SIMD2<Double>, _ d: Double) -> SIMD4<Float> {
            let v = vector(d)
            return SIMD4(Float(p.x), Float(p.y), Float(v.x), Float(v.y))
        }
        var result = Array(repeating: SIMD4<Float>.zero, count: count * 2 - 1)
        var middleCenter = SIMD2<Double>.zero
        if count.isMultiple(of: 2) {
            let angle = turn(directions[mid], directions[mid + 1])
            let shift = (angle - min(bend, max(-bend, angle))) / 2
            directions[mid] += shift
            directions[mid + 1] -= shift
            middleCenter = vector(directions[mid]) * -arm
        }
        result[2 * mid] = part(middleCenter, directions[mid])
        for sign in [-1, 1] {
            var p = middleCenter
            var i = mid
            while directions.indices.contains(i + sign) {
                let j = i + sign
                let angle = max(-bend, min(bend, turn(directions[i], directions[j])))
                directions[j] = directions[i] + angle
                let joint = p + vector(directions[i]) * (Double(sign) * arm)
                result[2 * i + sign] = part(joint, directions[i] + angle / 2)
                p = joint + vector(directions[j]) * (Double(sign) * arm)
                result[j * 2] = part(p, directions[j])
                i = j
            }
        }
        return result
    }
}

struct FleetDraw {
    let model: Model
    let anchor: CGPoint
    let size: Double
    let poses: [SIMD4<Float>]
}

private let shader = """
#include <metal_stdlib>
using namespace metal;
struct Vertex { packed_float3 xyz; uchar4 color; };
struct Pixel { float4 position [[position]]; half3 color; };
struct View { float4 viewport; float4 camera; float4 lens; };
vertex Pixel vehicle(uint i [[vertex_id]], const device Vertex* v [[buffer(0)]],
    constant View& view [[buffer(1)]], constant float4* poses [[buffer(2)]]) {
    const float3 p = float3(v[i].xyz);
    const float4 car = poses[v[i].color.w];
    const float2 xy = car.xy + float2(dot(p.xy, car.wz), p.y * car.w - p.x * car.z);
    const float4 camera = view.camera;
    const float2 planar = view.viewport.xy + camera.x * float2(xy.x, -xy.y * camera.y - p.z * camera.z);
    const float z = (xy.y * camera.z - p.z * camera.y) * camera.x;
    const float2 pixel = view.lens.xy + (planar - view.lens.xy) / max(0.1f, 1.0f + z * view.lens.z);
    Pixel out;
    float depth = 0.5f + (z - view.viewport.y) * 0.00005f;
    out.position = float4(pixel * view.viewport.zw + float2(-1,1), depth, 1);
    out.color = half3(v[i].color.xyz) / 255.0h;
    return out;
}
fragment half4 paint(Pixel in [[stage_in]]) { return half4(in.color,1.0h); }
"""

// One transparent, on-demand Metal layer. The base map keeps ownership of its
// own renderer, labels and gestures. No textures, repeated model loads or
// screen captures are required.
@MainActor
final class FleetLayer: MTKView {
    private let queue: any MTLCommandQueue
    private let pipeline: any MTLRenderPipelineState
    private let depth: any MTLDepthStencilState
    private let vertices: any MTLBuffer
    let models: [String: Model]
    private var empty = true
    private var pending: [FleetDraw] = []
    private var camera: GroundLens?

    init?(with device: (any MTLDevice)? = MTLCreateSystemDefaultDevice()) {
        let stencil = MTLDepthStencilDescriptor()
        stencil.depthCompareFunction = .lessEqual
        stencil.isDepthWriteEnabled = true
        guard let device,
              let queue = device.makeCommandQueue(), let depth = device.makeDepthStencilState(descriptor: stencil),
              let details = bundleData("fleet", as: [String: Model].self),
              let url = Bundle.main.url(forResource: "fleet", withExtension: "bin"),
              let data = try? Data(contentsOf: url, options: .mappedIfSafe),
              details.values.allSatisfy({ $0.first >= 0 && $0.vertices > 0 && $0.first + $0.vertices <= data.count / 16 }),
              let vertices = data.withUnsafeBytes({ b in b.baseAddress.flatMap { device.makeBuffer(bytes: $0, length: b.count) } }),
              let library = try? device.makeLibrary(source: shader, options: nil) else { return nil }
        let descriptor = MTLRenderPipelineDescriptor()
        descriptor.vertexFunction = library.makeFunction(name: "vehicle")
        descriptor.fragmentFunction = library.makeFunction(name: "paint")
        descriptor.colorAttachments[0].pixelFormat = .bgra8Unorm
        descriptor.depthAttachmentPixelFormat = .depth32Float
        guard let pipeline = try? device.makeRenderPipelineState(descriptor: descriptor) else { return nil }
        self.queue = queue
        self.depth = depth
        self.pipeline = pipeline
        self.vertices = vertices
        self.models = details
        super.init(frame: .zero, device: device)
        isUserInteractionEnabled = false
        isOpaque = false
        layer.isOpaque = false
        backgroundColor = .clear
        isPaused = true
        enableSetNeedsDisplay = false
        depthStencilPixelFormat = .depth32Float
        clearColor = MTLClearColorMake(0, 0, 0, 0)
    }
    required init(coder: NSCoder) { fatalError("Programmatic view") }

    func display(_ draws: [FleetDraw], lens: GroundLens?) {
        guard !draws.isEmpty || !empty, bounds.width > 0, bounds.height > 0, window != nil else { return }
        pending = draws
        camera = lens
        // MTKView rotates the drawable only after its draw callback returns.
        // Two camera updates can arrive within the same display interval.
        draw()
    }

    override func draw(_ rect: CGRect) {
        let draws = pending, lens = camera
        guard !draws.isEmpty || !empty,
              let buffer = queue.makeCommandBuffer(),
              let pass = currentRenderPassDescriptor, let target = currentDrawable,
              let encoder = buffer.makeRenderCommandEncoder(descriptor: pass) else { return }
        empty = draws.isEmpty
        encoder.setRenderPipelineState(pipeline)
        encoder.setDepthStencilState(depth)
        encoder.setVertexBuffer(vertices, offset: 0, index: 0)
        let angle = Float(lens?.angle ?? 0)
        let center = lens?.center ?? .zero
        let inverse = Float(1 / (lens?.focal ?? 1))
        for draw in draws {
            let values: [Float] = [Float(draw.anchor.x), Float(draw.anchor.y), 2 / Float(bounds.width),
                -2 / Float(bounds.height), Float(draw.size), cos(angle), sin(angle), 0,
                Float(center.x), Float(center.y), inverse, 0]
            values.withUnsafeBytes { encoder.setVertexBytes($0.baseAddress!, length: $0.count, index: 1) }
            draw.poses.withUnsafeBytes { encoder.setVertexBytes($0.baseAddress!, length: $0.count, index: 2) }
            encoder.drawPrimitives(type: .triangle, vertexStart: draw.model.first, vertexCount: draw.model.vertices)
        }
        encoder.endEncoding()
        buffer.present(target)
        buffer.commit()
    }
}
