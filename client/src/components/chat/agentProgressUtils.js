export const AGENT_STAGES = [
  'Retrieving Schema',
  'Generating SQL',
  'Validating AST',
  'Executing SQL',
  'Building Chart',
];

export function createInitialAgentStages() {
  return AGENT_STAGES.map((name, idx) => ({
    node: name,
    status: idx === 0 ? 'started' : 'pending',
    message: idx === 0 ? 'Initializing agent workflow...' : '',
  }));
}

export function applyProgressEvent(stages, event) {
  if (!event || !event.node) return stages;
  const targetIdx = AGENT_STAGES.indexOf(event.node);
  if (targetIdx === -1) return stages;

  return stages.map((stage, idx) => {
    if (idx === targetIdx) {
      return {
        ...stage,
        status: event.status || stage.status,
        message: event.message || stage.message,
      };
    }
    // Ensure prior stages are marked completed when a later stage starts
    if (idx < targetIdx && event.status === 'started' && stage.status !== 'failed') {
      return {
        ...stage,
        status: 'completed',
      };
    }
    return stage;
  });
}

