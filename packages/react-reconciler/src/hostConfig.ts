export let currentHostConfig: any = null;

export type Container = Element;
export type Instance = Element;

export function injectHostConfig(hostConfig: any) {
	currentHostConfig = hostConfig;
}
