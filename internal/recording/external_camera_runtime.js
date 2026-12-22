    const externalView = id + "/external-view";
    let externalClock = null;
    let externalFrames = 0;
    const externalTick = (curTime, tick) => {
        const offset = tick - curTime * externalTickRate;
        if (externalClock !== null && Math.abs(offset - externalClock) > 4) externalClock = null;
        if (externalClock === null || (activeSegment === null && offset > externalClock)) externalClock = offset;
        return externalClock + curTime * externalTickRate;
    };
    const externalPose = (at) => {
        const shot = externalShots.find((candidate) => at >= candidate.from && at < candidate.to);
        if (shot === undefined) return undefined;
        const position = (at - shot.from) / externalSampleTicks;
        const index = Math.min(Math.floor(position), shot.samples.length - 2);
        const part = position - index;
        const [x, y, z, pitch, yaw] = shot.samples[index].map((value, axis) => value + (shot.samples[index + 1][axis] - value) * part);
        return { x, y, z, rX: pitch, rY: yaw - 360 * Math.round(yaw / 360), rZ: 0, fov: shot.fov };
    };
    mirv.events.cViewRenderSetupView.on(externalView, (e) => {
        if (fatal || pendingQuitFrames > 0 || !mirv.isPlayingDemo()) return undefined;
        const tick = mirv.getDemoTick();
        if (tick === undefined || tick < externalFrom || tick > externalTo) {
            externalClock = null;
            return undefined;
        }
        const pose = externalPose(Math.min(externalTo - 0.001, Math.max(externalFirst, externalTick(e.curTime, tick))));
        if (pose !== undefined && activeSegment !== null) externalFrames++;
        return pose;
    });
