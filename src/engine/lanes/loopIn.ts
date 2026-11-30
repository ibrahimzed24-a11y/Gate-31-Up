import { registerLaneModule, type LaneModule, type LanePorts, type LaneTimeline } from '../laneRegistry';
import type { AutomationLane, LaneDeck, LanePoint } from '../lanes';
import { targetDecks } from './helpers';

export const loopInLaneModule: LaneModule = {
    control: 'loopIn',
    schedule(_ctx: BaseAudioContext, lane: AutomationLane, _timeline: LaneTimeline, ports: LanePorts) {
        if (!lane.points.length) return;
        const pts = [...lane.points].sort((a, b) => a.beat - b.beat);
        const anchor = Math.max(0, Math.round(pts[0].value));
        for (const d of targetDecks(ports, lane.deck)) {
            d.loopState.loopInBeat = anchor;
        }
    },
    clear(ports: LanePorts, deck: LaneDeck = 'both') {
        for (const d of targetDecks(ports, deck)) {
            d.loopState.loopInBeat = 0;
        }
    },
    defaultShape(lengthBeats = 16): LanePoint[] {
        const L = Math.max(4, Math.round(lengthBeats));
        const anchor = Math.round(L / 4);
        return [
            { beat: 0, value: anchor, curve: 'step' },
            { beat: L, value: anchor, curve: 'step' },
        ];
    },
};

registerLaneModule(loopInLaneModule);
