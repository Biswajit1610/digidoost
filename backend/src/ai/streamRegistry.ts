class StreamRegistry {
  private readonly controllers = new Map<string, AbortController>();

  register(requestId: string): AbortController {
    const controller = new AbortController();
    this.controllers.set(requestId, controller);
    return controller;
  }

  abort(requestId: string): boolean {
    const controller = this.controllers.get(requestId);
    if (!controller) return false;
    controller.abort();
    this.controllers.delete(requestId);
    return true;
  }

  cleanup(requestId: string): void {
    this.controllers.delete(requestId);
  }
}

export const streamRegistry = new StreamRegistry();
