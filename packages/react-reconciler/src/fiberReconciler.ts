import {
	unstable_ImmediatePriority,
	unstable_runWithPriority
} from 'scheduler';
import { ReactElementType } from 'shared';
import { FiberNode, FiberRootNode } from './fiber';
import { requestUpdateLane } from './fiberLanes';
import {
	createUpdate,
	createUpdateQueue,
	enqueueUpdate,
	UpdateQueue
} from './updateQueue';
import { scheduleUpdateOnFiber } from './workLoop';
import { HOST_ROOT } from './workTags';
import type { Container } from './hostConfig';

export function createContainer(container: Container) {
	const hostRootFiber = new FiberNode(HOST_ROOT, {}, null);
	const root = new FiberRootNode(container, hostRootFiber);

	// hostRootFiber.updateQueue = {
	// 	shared: {
	// 		pending: null
	// 	},
	// 	dispatch: null
	// }
	hostRootFiber.updateQueue = createUpdateQueue();
	return root;
}

export function updateContainer(
	// element为createRoot().render(<App />)中的App元素
	element: ReactElementType | null,
	root: FiberRootNode
) {
	unstable_runWithPriority(unstable_ImmediatePriority, () => {
		const hostRootFiber = root.current;
		// scheduler的优先级（table_ImmediatePriority）转换为Lane（可以理解为react内部调度优先级）
		// lane 最终为 SyncLane
		const lane = requestUpdateLane();

		// {
		// 	action: element,
		// 	lane: 'SyncLane',
		// 	next: null,
		// 	hasEagerState: false,
		// 	eagerState: false
		// }
		const update = createUpdate<ReactElementType | null>(element, lane);
		// hostRootFiber.updateQueue = {
		// 	shared: {
		// 		pending: 	{
		// 			action: element,
		// 			lane: 'SyncLane',
		// 			next: null,
		// 			hasEagerState: false,
		// 			eagerState: false
		// 			next: self // 指向自身
		// 		}
		// 	},
		// 	dispatch: null
		// }
		enqueueUpdate(
			hostRootFiber.updateQueue as UpdateQueue<ReactElementType | null>,
			update,
			hostRootFiber,
			lane
		);
		// 调度更新
		FiberRootNode.pendingLanes = 'SyncLane';
		scheduleUpdateOnFiber(hostRootFiber, lane);
	});
	return element;
}
