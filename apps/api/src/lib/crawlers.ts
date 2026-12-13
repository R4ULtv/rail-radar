/**
 * Self-declared crawlers: Googlebot, bingbot, GPTBot, AdsBot-Google, Twitterbot, Meta's
 * webindexer, externalhit and externalagent, Bytespider and the like. "bot" must end the token,
 * so phone models such as "CUBOT X30" do not match.
 */
const CRAWLER_USER_AGENT =
  /bot(?:[/;)-]|$)|crawler|spider|webindexer|externalhit|externalagent|inspectiontool/i;

export function isCrawler(userAgent: string | undefined): boolean {
  return !!userAgent && CRAWLER_USER_AGENT.test(userAgent);
}
