// The one place the interface meets whatever reads the visitor's request.
//
// Today that is demo-router.js. When the official agentify-website runtime is added, Live
// mode returns the same shapes from here and the interface does not change. The cost
// meter (withAgentMeter) wraps the runtime here too.
import { readPrompt } from "./demo-router.js";
import { makePlan, survey } from "./planner.js";

export const LIVE_READY = false;

export function createRuntime({ call }) {
  const tools = (signal, onStep) => ({
    onStep,
    ask(vendor, action, args) {
      if (signal?.aborted) throw new DOMException("Stopped", "AbortError");
      return call(vendor, action, args, signal);
    },
  });
  return {
    read: (text, event) => readPrompt(text, event),
    plan: (request, { signal, onStep }) => makePlan(request, tools(signal, onStep)),
    price: (request) => survey(request, tools()),
    tools,
  };
}
