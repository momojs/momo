/**
 * `origin` 只接受协议、主机、端口。
 * `request` 同样要求 HTTP(S) 且不带账号，但允许路径、查询和片段。
 */
export function isCsrfUrl(
  url: URL,
  kind: 'origin' | 'request' = 'origin',
): boolean {
  const { protocol, username, password, pathname, search, hash } = url;
  const endpoint =
    (protocol === 'http:' || protocol === 'https:') && !username && !password;
  const bare = pathname === '/' && !search && !hash;
  return endpoint && (kind === 'request' || bare);
}
