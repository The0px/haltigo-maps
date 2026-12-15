package com.nxtaigen.mytec

import android.content.Context
import android.graphics.SurfaceTexture
import android.opengl.EGL14.*
import android.opengl.GLES20.*
import android.os.Handler
import android.os.HandlerThread
import android.view.TextureView
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.cos
import kotlin.math.sin
import org.json.JSONObject

internal data class DrawCar(
    val model: FleetModel,
    val x: Float,
    val y: Float,
    val scale: Float,
    val poses: FloatArray,
)

private class DrawScene(val cars: List<DrawCar>, val lens: GroundLens?)

/**
 * Maps can render into the window's own texture. A second SurfaceView would punch through it and
 * leave a black rectangle behind the vehicle models. Composite the two textures in order, below
 * Compose and its controls.
 */
internal class VehicleLayer(context: Context) :
    TextureView(context), TextureView.SurfaceTextureListener {
    private var window: FleetWindow? = null
    private var active = false
    private var scene = DrawScene(emptyList(), null)
    val models
        get() = window?.renderer?.models.orEmpty()

    init {
        isOpaque = false
        surfaceTextureListener = this
        isClickable = false
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    fun display(cars: List<DrawCar>, lens: GroundLens?) {
        if (cars.isEmpty() && scene.cars.isEmpty()) return
        scene = DrawScene(cars, lens)
        if (active) window?.submit(scene)
    }

    fun onPause() {
        active = false
    }

    fun onResume() {
        active = true
        window?.submit(scene)
    }

    override fun onSurfaceTextureAvailable(texture: SurfaceTexture, width: Int, height: Int) {
        window =
            FleetWindow(context.applicationContext, texture).also {
                it.resize(width, height, scene)
            }
    }

    override fun onSurfaceTextureSizeChanged(texture: SurfaceTexture, width: Int, height: Int) {
        window?.resize(width, height, scene)
    }

    override fun onSurfaceTextureDestroyed(texture: SurfaceTexture): Boolean {
        val current = window ?: return true
        window = null
        // Only the render thread can release the texture, after any pending swap.
        current.release()
        return false
    }

    override fun onSurfaceTextureUpdated(texture: SurfaceTexture) = Unit
}

private class FleetWindow(context: Context, private val texture: SurfaceTexture) {
    val renderer = FleetRenderer(context)
    private val thread = HandlerThread("Haltigo Fleet").apply { start() }
    private val queue = Handler(thread.looper)
    private var display = EGL_NO_DISPLAY
    private var device = EGL_NO_CONTEXT
    private var surface = EGL_NO_SURFACE
    private var retries = 0
    private var width = 0
    private var height = 0
    @Volatile private var closed = false
    @Volatile private var scene = DrawScene(emptyList(), null)

    private fun open() {
        display = eglGetDisplay(EGL_DEFAULT_DISPLAY)
        check(display != EGL_NO_DISPLAY && eglInitialize(display, null, 0, null, 0))
        val attributes =
            intArrayOf(
                EGL_RENDERABLE_TYPE,
                EGL_OPENGL_ES2_BIT,
                EGL_SURFACE_TYPE,
                EGL_WINDOW_BIT,
                EGL_RED_SIZE,
                8,
                EGL_GREEN_SIZE,
                8,
                EGL_BLUE_SIZE,
                8,
                EGL_ALPHA_SIZE,
                8,
                EGL_DEPTH_SIZE,
                16,
                EGL_NONE,
            )
        val choices = arrayOfNulls<android.opengl.EGLConfig>(1)
        val count = IntArray(1)
        check(eglChooseConfig(display, attributes, 0, choices, 0, 1, count, 0) && count[0] > 0)
        val config = requireNotNull(choices[0])
        device =
            eglCreateContext(
                display,
                config,
                EGL_NO_CONTEXT,
                intArrayOf(EGL_CONTEXT_CLIENT_VERSION, 2, EGL_NONE),
                0,
            )
        check(device != EGL_NO_CONTEXT)
        surface = eglCreateWindowSurface(display, config, texture, intArrayOf(EGL_NONE), 0)
        check(surface != EGL_NO_SURFACE && eglMakeCurrent(display, surface, surface, device))
        renderer.prepare()
        renderer.resize(width, height)
    }

    private fun dispose() {
        renderer.reset()
        if (display != EGL_NO_DISPLAY) {
            eglMakeCurrent(display, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT)
            if (surface != EGL_NO_SURFACE) eglDestroySurface(display, surface)
            if (device != EGL_NO_CONTEXT) eglDestroyContext(display, device)
            eglTerminate(display)
        }
        surface = EGL_NO_SURFACE
        device = EGL_NO_CONTEXT
        display = EGL_NO_DISPLAY
        eglReleaseThread()
    }

    private val frame = Runnable {
        if (!closed && retries < 2 && width > 0 && height > 0) {
            runCatching {
                if (surface == EGL_NO_SURFACE) open()
                renderer.draw(scene)
                check(eglSwapBuffers(display, surface))
                retries = 0
            }
                .onFailure {
                    retries++
                    dispose()
                }
        }
    }

    // Drop intermediate requests rather than accumulating a backlog when the
    // map camera is moving faster than this device can draw a full frame.
    fun submit(value: DrawScene) {
        scene = value
        queue.removeCallbacks(frame)
        queue.post(frame)
    }

    fun resize(w: Int, h: Int, value: DrawScene) {
        queue.post {
            width = w
            height = h
            if (surface != EGL_NO_SURFACE) renderer.resize(w, h)
        }
        submit(value)
    }

    fun release() {
        closed = true
        queue.removeCallbacksAndMessages(null)
        queue.post {
            dispose()
            texture.release()
            thread.quitSafely()
        }
    }
}

private class FleetRenderer(private val context: Context) {
    @Volatile var models = emptyMap<String, FleetModel>()
    private var program = 0
    private var buffer = 0
    private var camera = 0
    private var viewport = 0
    private var lens = 0
    private var parts = 0
    private var width = 1
    private var height = 1

    private fun compile(kind: Int, code: String): Int {
        val shader = glCreateShader(kind)
        glShaderSource(shader, code)
        glCompileShader(shader)
        val state = IntArray(1)
        glGetShaderiv(shader, GL_COMPILE_STATUS, state, 0)
        require(state[0] == GL_TRUE)
        return shader
    }

    fun reset() {
        program = 0
        models = emptyMap()
    }

    fun prepare() {
        reset()
        glClearColor(0f, 0f, 0f, 0f)
        // The GL thread owns all file I/O, compilation and GPU objects.
        runCatching {
            val data = context.assets.open("fleet.bin").use { it.readBytes() }
            val json =
                JSONObject(context.assets.open("fleet.json").bufferedReader().use { it.readText() })
            val fleet =
                json.keys().asSequence().associateWith { key ->
                    FleetModel(json.getJSONObject(key))
                }
            require(fleet.values.all { (it.first + it.vertices) * 16 <= data.size })
            val packed =
                ByteBuffer.allocateDirect(data.size).order(ByteOrder.nativeOrder()).apply {
                    put(data)
                    rewind()
                }
            val v = compile(GL_VERTEX_SHADER, vertex)
            val f = compile(GL_FRAGMENT_SHADER, fragment)
            val shader = glCreateProgram()
            glAttachShader(shader, v)
            glAttachShader(shader, f)
            glBindAttribLocation(shader, 0, "position")
            glBindAttribLocation(shader, 1, "tint")
            glLinkProgram(shader)
            glDeleteShader(v)
            glDeleteShader(f)
            val state = IntArray(1)
            glGetProgramiv(shader, GL_LINK_STATUS, state, 0)
            require(state[0] == GL_TRUE)
            camera = glGetUniformLocation(shader, "camera")
            viewport = glGetUniformLocation(shader, "viewport")
            lens = glGetUniformLocation(shader, "lens")
            parts = glGetUniformLocation(shader, "parts[0]")
            glGenBuffers(1, state, 0)
            buffer = state[0]
            glBindBuffer(GL_ARRAY_BUFFER, buffer)
            glBufferData(GL_ARRAY_BUFFER, data.size, packed, GL_STATIC_DRAW)
            glEnable(GL_DEPTH_TEST)
            glDepthFunc(GL_LEQUAL)
            require(glGetError() == GL_NO_ERROR && parts >= 0)
            program = shader
            models = fleet
        }
    }

    fun resize(w: Int, h: Int) {
        width = w.coerceAtLeast(1)
        height = h.coerceAtLeast(1)
        glViewport(0, 0, width, height)
    }

    fun draw(scene: DrawScene) {
        glClear(GL_COLOR_BUFFER_BIT or GL_DEPTH_BUFFER_BIT)
        if (program == 0 || scene.cars.isEmpty()) return
        glUseProgram(program)
        glBindBuffer(GL_ARRAY_BUFFER, buffer)
        glEnableVertexAttribArray(0)
        glEnableVertexAttribArray(1)
        glVertexAttribPointer(0, 3, GL_FLOAT, false, 16, 0)
        glVertexAttribPointer(1, 4, GL_UNSIGNED_BYTE, true, 16, 12)
        val ground = scene.lens ?: return
        glUniform3f(lens, ground.x.toFloat(), ground.y.toFloat(), 1f / ground.focal)
        val pitch = Math.toRadians(ground.tilt.toDouble())
        val c = cos(pitch).toFloat()
        val s = sin(pitch).toFloat()
        for (car in scene.cars) {
            glUniform4f(viewport, car.x, car.y, 2f / width, -2f / height)
            glUniform3f(camera, car.scale, c, s)
            glUniform4fv(parts, car.poses.size / 4, car.poses, 0)
            glDrawArrays(GL_TRIANGLES, car.model.first, car.model.vertices)
        }
    }

    companion object {
        private const val vertex =
            """
            precision highp float;
            attribute vec3 position;
            attribute vec4 tint;
            uniform vec4 viewport;
            uniform vec3 camera;
            uniform vec3 lens;
            uniform vec4 parts[13];
            varying lowp vec3 color;
            void main() {
                vec4 car = parts[int(tint.a*255.0+0.5)];
                vec2 xy = car.xy+vec2(dot(position.xy,car.wz),position.y*car.w-position.x*car.z);
                vec2 pixel = viewport.xy + camera.x * vec2(xy.x,-xy.y*camera.y-position.z*camera.z);
                float z = (xy.y*camera.z-position.z*camera.y)*camera.x;
                pixel = lens.xy+(pixel-lens.xy)/max(0.1,1.0+z*lens.z);
                float depth = (z-viewport.y)*0.0001;
                gl_Position = vec4(pixel*viewport.zw+vec2(-1.0,1.0),depth,1.0);
                color = tint.rgb;
            }
        """
        private const val fragment =
            """
            precision mediump float;
            varying lowp vec3 color;
            void main() { gl_FragColor = vec4(color,1.0); }
        """
    }
}
