import { currentHostConfig, Instance, Container } from './hostConfig';

import { FiberNode } from './fiber';
import { NoFlags, Ref, Update } from './fiberFlags';
import {
	HOST_ROOT,
	HOST_TEXT,
	HOST_COMPONENT,
	FUNCTION_COMPONENT,
	FRAGMENT,
	CONTEXT_PROVIDER,
	MEMO_COMPONENT
} from './workTags';
import { popProvider } from './fiberContext';
import { mergeLanes, NoLanes } from './fiberLanes';

function markUpdate(fiber: FiberNode) {
	fiber.flags |= Update;
}

function markRef(fiber: FiberNode) {
	fiber.flags |= Ref;
}

// 如果子节点是 HOST_COMPONENT 如div、span等，则将所有子节点的dom插入到父节点的stateNode中并标记 Ref
// 将子节点自身的和后代节点的 flags和lanes 冒泡到父节点
export const completeWork = (wip: FiberNode) => {
	// 递归中的归

	const newProps = wip.pendingProps;
	const current = wip.alternate;

	switch (wip.tag) {
		case HOST_COMPONENT:
			if (current !== null && wip.stateNode) {
				// TODO update
				// 1. props是否变化 {onClick: xx} {onClick: xxx}
				// 2. className style 是否变化
				// 3. 事件是否变化

				// 上述其一变化的话，标记Update
				markUpdate(wip);
				// 如果当前ref和新ref不一致，标记Ref
				if (current.ref !== wip.ref) {
					markRef(wip);
				}
			} else {
				// mount
				// 1. 构建DOM
				const instance = currentHostConfig.createInstance(wip.type, newProps);
				// 2. 将DOM插入到DOM树中
				appendAllChildren(instance, wip);
				wip.stateNode = instance;
				// 标记Ref
				if (wip.ref !== null) {
					markRef(wip);
				}
			}
			bubbleProperties(wip);
			return null;
		case HOST_TEXT:
			if (current !== null && wip.stateNode) {
				// update
				const oldText = current.memoizedProps?.content;
				const newText = newProps.content;
				if (oldText !== newText) {
					markUpdate(wip);
				}
			} else {
				// 1. 构建DOM
				const instance = currentHostConfig.createTextInstance(newProps.content);
				wip.stateNode = instance;
			}
			bubbleProperties(wip);
			return null;
		case HOST_ROOT:
		case FUNCTION_COMPONENT:
		case FRAGMENT:
		case MEMO_COMPONENT:
			bubbleProperties(wip);
			return null;
		case CONTEXT_PROVIDER:
			const context = wip.type._context;
			popProvider(context);
			bubbleProperties(wip);
			return null;
		default:
			if (__DEV__) {
				console.warn('未处理的completeWork情况', wip);
			}
			break;
	}
};

// 递归树（从当前节点往下递 往右往上归）寻找宿主节点（如 div、span），插入到父节点的stateNode中
function appendAllChildren(parent: Container | Instance, wip: FiberNode) {
	let node = wip.child;

	while (node !== null) {
		if (node.tag === HOST_COMPONENT || node.tag === HOST_TEXT) {
			currentHostConfig.appendInitialChild(parent, node?.stateNode);
		} else if (node.child !== null) {
			node.child.return = node;
			node = node.child;
			continue;
		}

		if (node === wip) {
			return;
		}

		while (node.sibling === null) {
			if (node.return === null || node.return === wip) {
				return;
			}
			node = node?.return;
		}
		node.sibling.return = node.return;
		node = node.sibling;
	}
}

/// 将子节点自身的和后代节点的 flags和lanes 冒泡到父节点
function bubbleProperties(wip: FiberNode) {
	let subtreeFlags = NoFlags;
	let child = wip.child;
	let newChildLanes = NoLanes;

	while (child !== null) {
		subtreeFlags |= child.subtreeFlags;
		subtreeFlags |= child.flags;

		// child.lanes child.childLanes
		newChildLanes = mergeLanes(
			newChildLanes,
			mergeLanes(child.lanes, child.childLanes)
		);

		child.return = wip;
		child = child.sibling;
	}
	wip.subtreeFlags |= subtreeFlags;
	wip.childLanes = newChildLanes;
}
