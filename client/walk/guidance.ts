import { tr } from '../../shared/i18n'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Fix } from '../../shared/tracking'
import type { Place, Walk, WalkingPace } from '../../shared/types'
import { walkProgress, type WalkCourse } from '../../shared/walking'
import { asPlace, useReroute } from '../location'
import { route, type RouteState } from '../routing'
import { useVoice } from '../voice'
import {
  followFix,
  playWalk,
  sampleMotion,
  stableOffset,
  stopped,
  type WalkCue,
  type WalkPlan,
} from './course'

// The planner already follows the approach and updates reachable departures.
// After leaving the tram, pin the actual address, even if the timetable changes.
export function useWalkPath(
  plan: WalkPlan,
  access: RouteState,
  now: number,
  pace: WalkingPace,
  fix?: Fix,
) {
  const approach = plan.live && plan.leg === 'toStation'
  const lastLeg = plan.live && !approach
  const [origin, reroute] = useState<Place>()
  const [updated, setUpdated] = useState<Walk>()
  const [failure, setFailure] = useState('')
  const walk = approach ? (access.details?.toStation ?? plan.walk) : (updated ?? plan.walk)
  const lastProgress = useMemo(
    () => (lastLeg ? walkProgress(walk, now, fix, plan.target, true) : undefined),
    [walk, lastLeg, now, fix, plan.target],
  )
  const progress = approach ? access.walkState : lastProgress
  useReroute(
    lastLeg,
    fix,
    origin?.coord ?? walk.path[0],
    progress?.source === 'off-route',
    reroute,
    true,
  )
  useEffect(() => {
    if (!origin || !lastLeg) return
    const controller = new AbortController()
    setFailure('')
    route(origin.coord, plan.target, controller.signal, pace)
      .then((path) => {
        if (!controller.signal.aborted) setUpdated(path)
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted)
          setFailure(e instanceof Error ? e.message : tr('Chemin indisponible.'))
      })
    return () => controller.abort()
  }, [origin, plan.target, pace, lastLeg])
  const error = approach ? access.error || access.detailError : failure
  const recalculate = () => {
    if (approach) access.retry()
    else if (fix) reroute(asPlace(fix))
  }
  return { walk, progress, error, recalculate }
}

export function useWalkPosition(course: WalkCourse, measured: number | undefined, accuracy: number) {
  const last = useRef({ course, offset: measured })
  const offset =
    last.current.course !== course || measured === course.path.total
      ? measured
      : stableOffset(last.current.offset, measured, accuracy)
  useLayoutEffect(() => {
    last.current = { course, offset }
  }, [course, offset])
  return offset
}

// In the installed Android app the Back gesture should close guidance
// before leaving Haltigo Maps. Never put a location or an address in history.
export function useWalkBack(cancel: () => void) {
  const latest = useRef(cancel)
  useLayoutEffect(() => {
    latest.current = cancel
  }, [cancel])
  useEffect(() => {
    const key = 'haltigo-walk-' + performance.now()
    try {
      window.history.pushState({ haltigoWalk: key }, '')
    } catch {
      return
    }
    const back = () => latest.current()
    window.addEventListener('popstate', back)
    return () => {
      window.removeEventListener('popstate', back)
      if (window.history.state?.haltigoWalk === key) window.history.back()
    }
  }, [])
}

export function useWalkMotion(
  course: WalkCourse,
  live: boolean,
  measured: number | undefined,
  reduced: boolean,
) {
  const [motion, setMotion] = useState(stopped(measured))
  const [position, setPosition] = useState(measured ?? 0)
  const [rate, setRate] = useState(3)
  const previous = useRef({ course, live })
  useLayoutEffect(() => {
    const reset = course !== previous.current.course || live !== previous.current.live
    previous.current = { course, live }
    if (!live && !reset) return
    const now = performance.now()
    setMotion((old) => (reset ? stopped(measured) : followFix(old, measured, now, reduced)))
    if (reset) setPosition(measured ?? 0)
  }, [course, live, measured, reduced])
  // Live instructions already use the last GPS fix. Only the preview needs
  // a timer for its slider and text while WebGL interpolates the walk.
  useEffect(() => {
    if (live) return
    if (!motion.ms) {
      setPosition(motion.to)
      return
    }
    const tick = () => {
      const now = performance.now()
      const next = sampleMotion(motion, now)
      setPosition(next)
      if (now >= motion.start + motion.ms) setMotion(stopped(next))
    }
    const pauseOnHide = () => {
      if (document.hidden) setMotion(stopped(sampleMotion(motion, performance.now())))
    }
    const id = setInterval(tick, 125)
    document.addEventListener('visibilitychange', pauseOnHide)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', pauseOnHide)
    }
  }, [motion, live])
  const playing = !live && !!motion.ms
  function seek(value: number) {
    setMotion(stopped(value))
    setPosition(value)
  }
  function play() {
    const now = performance.now()
    if (playing) seek(sampleMotion(motion, now))
    else setMotion(playWalk(course, position, rate, now))
  }
  function speed() {
    const next = rate === 1 ? 3 : rate === 3 ? 8 : 1
    const now = performance.now()
    if (playing) setMotion(playWalk(course, sampleMotion(motion, now), next, now))
    setRate(next)
  }
  return { motion, position: live ? motion.to : position, playing, rate, seek, play, speed }
}

export function useWalkVoice(course: WalkCourse, cue: WalkCue, ready: boolean) {
  const voice = useVoice()
  const [enabled, enable] = useState(false)
  const last = useRef<{ course: WalkCourse; index: number; near: boolean }>(undefined)
  const near = cue.untilTurn <= 18
  function say() {
    last.current = { course, index: cue.index, near }
    voice.speak(cue.spoken)
  }
  function toggle() {
    if (enabled) {
      enable(false)
      voice.stop()
      last.current = undefined
    } else {
      enable(true)
      if (ready) say()
    }
  }
  useEffect(() => {
    if (!enabled) return
    if (!ready) {
      voice.stop()
      last.current = undefined
      return
    }
    const previous = last.current
    if (
      !previous ||
      previous.course !== course ||
      previous.index !== cue.index ||
      (!previous.near && near)
    )
      say()
  }, [enabled, course, ready, cue.index, near])
  useEffect(() => {
    if (voice.error) enable(false)
  }, [voice.error])
  return {
    available: !!window.speechSynthesis && !!window.SpeechSynthesisUtterance,
    enabled,
    toggle,
    error: voice.error,
  }
}
