import { ReactContext } from 'shared';
import { FiberNode } from './fiber';
import {
	Lane,
	NoLanes,
	includeSomeLanes,
	isSubsetOfLanes,
	mergeLanes
} from './fiberLanes';
import { markWipReceivedUpdate } from './beginWork';
import { CONTEXT_PROVIDER } from './workTags';

let lastContextDep: ContextItem<any> | null = null;

export interface ContextItem<Value> {
	context: ReactContext<Value>;
	memoizedState: Value;
	next: ContextItem<Value> | null;
}

let prevContextValue: any = null;
const prevContextValueStack: any[] = [];

export function pushProvider<T>(context: ReactContext<T>, newValue: T) {
	// 保存上一次的 context 值
	prevContextValueStack.push(prevContextValue);
	// 暂存当前的 context的 旧值
	prevContextValue = context._currentValue;
	// 更新当前的 context 新值
	context._currentValue = newValue;
}

export function popProvider<T>(context: ReactContext<T>) {
	// 设置当前的值为暂存的值
	context._currentValue = prevContextValue;
	// 暂存的值为 上一次的context 值
	// 上一次context的值 出栈
	prevContextValue = prevContextValueStack.pop();
}

export function prepareToReadContext(wip: FiberNode, renderLane: Lane) {
	lastContextDep = null;

	const deps = wip.dependencies;
	if (deps !== null) {
		const firstContext = deps.firstContext;
		if (firstContext !== null) {
			// 检查它所依赖的 Context 是否有高优先级的更新，如果有，就标记这个组件需要重新渲染（didReceiveUpdate 改为 true）
			if (includeSomeLanes(deps.lanes, renderLane)) {
				markWipReceivedUpdate();
			}
			// 避免重复更新 didReceiveUpdate
			deps.firstContext = null;
		}
	}
}

// 创建一个contextItem并添加到currentlyRenderingFiber.dependencies.firstContext
export function useContext<T>(
	consumer: FiberNode | null,
	context: ReactContext<T>
): T {
	if (consumer === null) {
		throw new Error('只能在函数组件中调用useContext');
	}
	const value = context._currentValue;

	// 建立 fiber -> context
	const contextItem: ContextItem<T> = {
		context,
		next: null,
		memoizedState: value
	};

	if (lastContextDep === null) {
		lastContextDep = contextItem;
		consumer.dependencies = {
			firstContext: contextItem,
			lanes: NoLanes
		};
	} else {
		lastContextDep = lastContextDep.next = contextItem;
	}

	return value;
}

// 当 Context 值改变时，递归树（从当前节点往下递 往右往上归）找到所有依赖该 Context 的节点
// 如果当前节点或其current节点的lanes上没有renderLane，则添加renderLane
// 再从当前节点往山归，childLanes上没有renderLane，则添加renderLane
export function propagateContextChange<T>(
	wip: FiberNode,
	context: ReactContext<T>,
	renderLane: Lane
) {
	let fiber = wip.child;
	if (fiber !== null) {
		fiber.return = wip;
	}

	while (fiber !== null) {
		let nextFiber = null;
		const deps = fiber.dependencies;
		if (deps !== null) {
			// 找到依赖该 Context 的组件，并标记更新，然后往上照
			nextFiber = fiber.child;

			let contextItem = deps.firstContext;
			while (contextItem !== null) {
				if (contextItem.context === context) {
					// 找到了
					fiber.lanes = mergeLanes(fiber.lanes, renderLane);
					const alternate = fiber.alternate;
					if (alternate !== null) {
						alternate.lanes = mergeLanes(alternate.lanes, renderLane);
					}
					// 往上
					scheduleContextWorkOnParentPath(fiber.return, wip, renderLane);
					deps.lanes = mergeLanes(deps.lanes, renderLane);
					break;
				}
				contextItem = contextItem.next;
			}
		} else if (fiber.tag === CONTEXT_PROVIDER) {
			nextFiber = fiber.type === wip.type ? null : fiber.child;
		} else {
			nextFiber = fiber.child;
		}

		if (nextFiber !== null) {
			// 找到了 子节点
			nextFiber.return = fiber;
		} else {
			// 没找到 子节点，找兄弟节点
			nextFiber = fiber;
			while (nextFiber !== null) {
				if (nextFiber === wip) {
					nextFiber = null;
					break;
				}
				const sibling = nextFiber.sibling;
				if (sibling !== null) {
					sibling.return = nextFiber.return;
					nextFiber = sibling;
					break;
				}
				nextFiber = nextFiber.return;
			}
		}
		fiber = nextFiber;
	}
}

// 从from节点往山归到to节点，如果节点或其current节点的childLanes上没有renderLane，则添加renderLane
function scheduleContextWorkOnParentPath(
	from: FiberNode | null, // 起始节点（通常是使用了 useContext 的组件）
	to: FiberNode, // 目标节点（通常是 provider 节点）
	renderLane: Lane // 更新的优先级
) {
	let node = from;

	while (node !== null) {
		const alternate = node.alternate;

		if (!isSubsetOfLanes(node.childLanes, renderLane)) {
			node.childLanes = mergeLanes(node.childLanes, renderLane);
			if (alternate !== null) {
				alternate.childLanes = mergeLanes(alternate.childLanes, renderLane);
			}
		} else if (
			alternate !== null &&
			!isSubsetOfLanes(alternate.childLanes, renderLane)
		) {
			alternate.childLanes = mergeLanes(alternate.childLanes, renderLane);
		}

		if (node === to) {
			break;
		}
		node = node.return;
	}
}
