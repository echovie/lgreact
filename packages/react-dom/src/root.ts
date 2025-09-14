import { Reconciler } from 'react-reconciler';
import * as hostConfig from './hostConfig';
import type { Container } from './hostConfig';
import { initEvent } from './SyntheticEvent';
import { ReactElementType } from 'shared';

export function createRoot(container: Container) {
	const MyRenderer = Reconciler(hostConfig);
	const root = MyRenderer.createContainer(container);

	return {
		render(element: ReactElementType) {
			// 在挂载dom上注册点击事件
			initEvent(container, 'click');
			return MyRenderer.updateContainer(element, root);
		}
	};
}
