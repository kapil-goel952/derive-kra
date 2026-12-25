export type GamePhase = 'running' | 'game-over';

export type GameOverReason = 'off-road' | 'collision';

export class GameState {
    phase: GamePhase = 'running';
    reason: GameOverReason | null = null;

    get isRunning(): boolean {
        return this.phase === 'running';
    }

    finish(reason: GameOverReason): void {
        if (!this.isRunning) return;

        this.phase = 'game-over';
        this.reason = reason;
    }

    reset(): void {
        this.phase = 'running';
        this.reason = null;
    }
}
