import { createContainer, updateContainer } from './fiberReconciler';
import { injectHostConfig } from './hostConfig';

export function Reconciler(hostConfig: any) {
	injectHostConfig(hostConfig);

	return {
		createContainer,
		updateContainer
	};
}
