import Foundation

extension Dashboard {
    var canBoard: Bool {
        guard let trip, trip.calls.indices.contains(tripStart), trip.calls.indices.contains(tripEnd), tripEnd > tripStart,
            !trip.calls[tripStart].cancelled, !trip.calls[tripEnd].cancelled, trip.calls[tripStart].board,
            trip.calls[tripEnd].alight, trip.display?.done != true, trip.validShape else { return false }
        let first = trip.calls[tripStart], last = trip.calls[tripEnd]
        return first.departure - 1800 <= now && now <= last.arrival + 900
    }
    func enableAlerts() {
        Task { [weak self] in
            guard let self else { return }
            let allowed = await self.guide.requestAlerts()
            self.notificationError = !allowed
            self.preferences.alerts = allowed
        }
    }
    private func needPosition(_ action: @escaping () -> Void) {
        if gps.allowed {
            if !gps.precise { gps.request(preciseIfNeeded: true) }
            action()
        }
        else if gps.denied { problem = "Localisation désactivée" }
        else { pendingGuidance = action; gps.request() }
    }
    func boardRide() {
        needPosition { [weak self] in
            guard let self, self.page == .vehicle, self.canBoard, let trip = self.trip,
                  let route = RideRoute(trip, from: self.tripStart, to: self.tripEnd) else { return }
            self.ride = route
            self.progress = nil
            self.baseProgress = nil
            self.markedStop = self.tripStart - 1
            self.guidanceSince = unixTime()
            self.notice = nil
            self.gps.guide(true, sensors: self.preferences.sensors)
            self.show(.ride, .small)
            if self.shareNextRide {
                self.shareNextRide = false
                self.sharing = Assistance(route.run, count: trip.calls.count)
                self.lastShare = 0
            }
            self.navigate()
            let point = route.course.point(self.progress?.offset ?? route.offsets[route.from])
            self.move(.point(point, 17.4), following: .vehicle)
        }
    }
    func startWalk() {
        needPosition { [weak self] in
            guard let self, self.page == .walking, let walk = self.walking else { return }
            self.walkStarted = true
            self.guidanceSince = unixTime()
            self.compass = true
            self.notice = nil
            self.gps.guide(true, sensors: self.preferences.sensors)
            self.level = .small
            self.move(.point(self.position ?? walk.course.point(0), 19), following: .pedestrian)
            self.navigate()
        }
    }
    func stopGuidance() {
        stopSharing()
        pendingGuidance = nil
        compass = false
        gps.guide(false)
        guide.end()
        walkStarted = false
        ride = nil
        progress = nil
        baseProgress = nil
        notice = nil
        focus = .free
        level = .middle
        if page == .ride { back() }
        routeVersion += 1
        fleetVersion += 1
    }
    func finishLeg() {
        let linked = itinerary.flatMap { item in item.legs.firstIndex(where: { $0.run == trip?.run && $0.end == ride?.to }) }
        stopGuidance()
        guard let linked, let itinerary else { home(); return }
        itineraryIndex = linked + 1
        if itineraryIndex == itinerary.legs.count && itinerary.link(itineraryIndex, origin: resolvedOrigin, destination: destination) == nil {
            home()
            return
        }
        page = .itinerary
        history = Array(history.prefix(while: { $0 != .itinerary }))
        move(.fit(itinerary.overview))
    }
    func goToNextLeg() {
        guard let item = itinerary else { return }
        if let link = item.link(itineraryIndex, origin: resolvedOrigin, destination: destination) {
            previewWalk(link)
        } else if item.legs.indices.contains(itineraryIndex) {
            let leg = item.legs[itineraryIndex]
            openTrip(leg.run, leg: leg)
        } else { home() }
    }
    func endWalk() {
        let next = walkNext
        stopGuidance()
        back()
        if let next { openTrip(next.run, leg: next) }
    }
    func toggleSharing() {
        guard let ride, let trip else { return }
        if sharing != nil { stopSharing() }
        else {
            sharing = Assistance(ride.run, count: trip.calls.count)
            lastShare = 0
            navigate()
        }
    }
    func stopSharing() {
        let pending = sharingTask
        sharingTask = nil
        relay?.stop()
        relay = nil
        radioKey = nil
        peerHint = nil
        shareError = false
        lastShare = 0
        if let sharing {
            self.sharing = nil
            // Serialize removal after any already-sent sample. No samples
            // are stored for later upload during a network outage.
            Task {
                await pending?.value
                _ = try? await sharing.exchange(nil, leave: true)
            }
        }
        if progress?.source == .peer { progress = baseProgress }
    }

    private func startRelay(_ key: String?) {
        guard let key, radioKey != key, let tag = RideTag(key), sharing != nil else { return }
        relay?.stop()
        radioKey = key
        let radio = PassengerRelay(tag: tag)
        relay = radio
        radio.onHint = { [weak self] in
            guard let self, self.sharing != nil else { return }
            self.now = unixTime()
            self.navigate()
        }
        radio.start()
        if let ride, let baseProgress { updateRelay(radio, on: ride, progress: baseProgress) }
    }

    private func updateRelay(_ radio: PassengerRelay, on ride: RideRoute, progress: ProgressReading) {
        let step = Assistance.Sample.measured(progress.offset, stops: ride.offsets, from: ride.from,
                                              to: ride.to, at: now).step
        radio.update(expected: step, sample: progress.sample, at: now)
    }

    private func exchange(_ sample: Assistance.Sample?) {
        guard let session = sharing, sharingTask == nil, now - lastShare >= 5 else { return }
        lastShare = now
        sharingTask = Task { [weak self] in
            do {
                let result = try await session.exchange(sample)
                guard let self, !Task.isCancelled, self.sharing?.member == session.member else { return }
                self.peerHint = result.hint
                self.shareError = false
                self.startRelay(result.key)
            } catch {
                if !Task.isCancelled && self?.sharing?.member == session.member { self?.shareError = true }
            }
            if self?.sharing?.member == session.member { self?.sharingTask = nil }
        }
    }
    func navigate() {
        if now - guidanceSince > 8 * 3600 {
            stopGuidance()
            return
        }
        if walkStarted { navigateWalk(); return }
        guard let trip, let ride else { return }
        let prior = baseProgress
        let stepping = gps.stepping
        guard let base = ride.progress(trip, now: now, fix: gps.reading, stepping: stepping, prior: prior, hint: nil) else {
            if sharing != nil { stopSharing() }
            return
        }
        // Keep shared estimates out of the next GPS match and stop alerts.
        baseProgress = base
        var p = base
        if sharing != nil {
            if base.confirmed && base.stopped && base.index == ride.to || trip.display?.done == true {
                stopSharing()
            } else {
                if let relay { updateRelay(relay, on: ride, progress: base) }
                exchange(base.sample)
                if !base.confirmed, let hint = Assistance.Sample.combine(relay?.hint, peerHint, at: now),
                   let assisted = ride.progress(trip, now: now, fix: nil, stepping: stepping, prior: prior, hint: hint),
                   assisted.source == .peer { p = assisted }
            }
        }
        progress = p
        let next = trip.calls[p.index]
        let arrival = trip.calls[ride.to]
        let confirmed = p.stopped && p.confirmed
        let title = confirmed ? language.text("À l’arrêt") : language.text("Prochain arrêt")
        let sign = trip.stopSign(at: now, progress: p, destination: ride.to)
        let exit = language.text("Descendre à {0}", arrival.stop.onBoardName(language))
        let eta = arrival.projected(arrival.arrival, at: now) == nil ? nil : arrival.displayTime(arrival.arrival, at: now)
        let detail = [exit, eta].compactMap { $0 }.joined(separator: " · ")
        guide.update(badge: trip.badge, icon: trip.line.mode.symbol, color: trip.line.color,
                     headline: sign?.stop.onBoardName(language) ?? exit, detail: sign == nil ? (eta ?? "") : detail,
                     quality: language.text(p.source.description), eta: sign?.displayedTime ?? "–",
                     fraction: ride.fraction(p.offset), lang: language)
        // Require an observation for each alert. Crossing a scheduled time
        // while offline must not turn into a false arrival announcement.
        if p.confirmed {
            let left = ride.offsets[p.index] - p.offset
            let approaching = left >= 0 && left <= (trip.line.mode == .train ? 260 : 90)
            if (confirmed || approaching) && p.index > markedStop {
                markedStop = p.index
                let cue = p.index == ride.to ? language.text("Prépare-toi à descendre") : title
                guide.announce("stop\(p.index)", title: cue, text: next.stop.name, language: language,
                               alerts: preferences.alerts, voice: preferences.voice)
            }
            if confirmed && p.index == ride.to {
                notice = language.text("Tu es arrivé à {0}", arrival.stop.name)
                stopSharing()
            }
        } else if trip.display?.done == true {
            notice = language.text("Arrivée à confirmer")
        }
    }
    var walkSignal: String {
        locationStatus == .ready ? LocationStatus.searching.message : locationStatus.message
    }

    private func navigateWalk() {
        guard var current = walking, let target = walkTarget else { return }
        current.update(gps.reading, now: now)
        walking = current
        let instruction = current.walk.cues.indices.contains(current.cue) ? current.walk.cues[current.cue] : nil
        let title = instruction?.labels?[language.rawValue] ?? instruction?.text ?? target.name
        let fraction = min(1, max(0, current.offset / max(1, current.course.length)))
        let remaining = Int(Double(current.walk.duration) * (1 - fraction))
        let quality = !current.fresh ? walkSignal : current.offRoute ? "Hors itinéraire" : "À pied"
        guide.update(badge: language.text("À pied"), icon: "figure.walk", color: "195cdb", headline: title,
                     detail: target.name, quality: language.text(quality), eta: clock(now + remaining),
                     fraction: fraction, lang: language)
        guard current.fresh else { return }
        if current.arrived {
            notice = language.text("Tu es arrivé à {0}", target.name)
            guide.announce("arrived", title: language.text("Arrivée"), text: target.name, language: language,
                           alerts: preferences.alerts, voice: preferences.voice)
        } else if current.offRoute {
            notice = language.text("Hors itinéraire")
        } else {
            notice = nil
            guide.announce("walk\(current.cue)", title: title, text: "", language: language,
                           alerts: preferences.alerts, voice: preferences.voice)
        }
    }
}
