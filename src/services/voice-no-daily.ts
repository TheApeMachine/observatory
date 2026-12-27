/**
 * Local stub replacing `@daily-co/daily-js` in Vite builds.
 *
 * `@pipecat-ai/websocket-transport` imports `@daily-co/daily-js` solely for its
 * unused `DailyMediaManager`. Observatory always supplies its own local
 * `ObservatoryVoiceMediaManager`, so Daily (and its Sentry dependency) is never bundled.
 */
const absentDailyClient = {
	getCallInstance(): undefined {
		return undefined;
	},
	createCallObject(): never {
		throw new Error(
			"Daily call client is disabled in Observatory; use ObservatoryVoiceMediaManager.",
		);
	},
};

export default absentDailyClient;
