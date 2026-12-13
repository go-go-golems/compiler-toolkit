// Defined by the workbench build using the Node host's ordered runtimeSources().
declare const CTK_RTQ_SOURCES: { file: string; source: string }[];
export const runtimeSources = () => CTK_RTQ_SOURCES;

// Browsers have no trap-free isProxy. Keep primitive and call feedback, but do
// not inspect objects, their prototypes or their elements to guess their maps.
export const opaqueReceiver = (_value: unknown) => true;
