import { currentHostConfig, Container, Instance } from './hostConfig';
import { FiberNode, FiberRootNode, PendingPassiveEffects } from './fiber';
import {
	ChildDeletion,
	Flags,
	LayoutMask,
	MutationMask,
	NoFlags,
	PassiveEffect,
	PassiveMask,
	Placement,
	Update,
	Ref
} from './fiberFlags';
import { Effect, FCUpdateQueue } from './fiberHooks';
import { HookHasEffect } from './hookEffectTags';
import {
	FUNCTION_COMPONENT,
	HOST_COMPONENT,
	HOST_ROOT,
	HOST_TEXT
} from './workTags';

let nextEffect: FiberNode | null = null;

// 递归树（从当前节点往下递 往右往上归）寻找含有指定标记的fiber，并执行callback
export const commitEffects = (
	phrase: 'mutation' | 'layout',
	mask: Flags,
	callback: (fiber: FiberNode, root: FiberRootNode) => void
) => {
	return (finishedWork: FiberNode, root: FiberRootNode) => {
		nextEffect = finishedWork;
		while (nextEffect !== null) {
			// 向下遍历子节点
			const child: FiberNode | null = nextEffect.child;

			if ((nextEffect.subtreeFlags & mask) !== NoFlags && child !== null) {
				nextEffect = child;
			} else {
				up: while (nextEffect !== null) {
					callback(nextEffect, root);
					const sibling: FiberNode | null = nextEffect.sibling;

					// 向右遍历兄弟节点
					if (sibling !== null) {
						nextEffect = sibling;
						break up;
					}
					nextEffect = nextEffect.return;
				}
			}
		}
	};
};

// 处理有标记的节点，并去除标记
const commitMutationEffectsOnFiber = (
	finishedWork: FiberNode,
	root: FiberRootNode
) => {
	const { flags, tag } = finishedWork;
	const current = finishedWork.alternate;

	if ((flags & Placement) !== NoFlags) {
		commitPlacement(finishedWork);
		finishedWork.flags &= ~Placement;
	}
	if ((flags & Update) !== NoFlags) {
		currentHostConfig.commitUpdate(finishedWork);
		finishedWork.flags &= ~Update;
	}
	if ((flags & ChildDeletion) !== NoFlags) {
		const deletions = finishedWork.deletions;
		if (deletions !== null) {
			deletions.forEach((childToDelete) => {
				commitDeletion(childToDelete, root);
			});
		}
		finishedWork.flags &= ~ChildDeletion;
	}
	if ((flags & PassiveEffect) !== NoFlags) {
		// 收集回调
		commitPassiveEffect(finishedWork, root, 'update');
		finishedWork.flags &= ~PassiveEffect;
	}

	if ((flags & Ref) !== NoFlags && tag === HOST_COMPONENT) {
		if (current !== null) {
			safelyDetachRef(current);
		}
	}
};

// 递归树（从当前节点往下递 往右往上归）寻找顶层宿主节点，传入并执行callback
function findHostSubtreeRoot(
	finishedWork: FiberNode,
	callback: (hostSubtreeRoot: FiberNode) => void
) {
	let hostSubtreeRoot = null;
	let node = finishedWork;
	while (true) {
		if (node.tag === HOST_COMPONENT) {
			if (hostSubtreeRoot === null) {
				// 还未发现 root，当前就是
				hostSubtreeRoot = node;
				callback(node);
			}
		} else if (node.tag === HOST_TEXT) {
			if (hostSubtreeRoot === null) {
				// 还未发现 root，text可以是顶层节点
				callback(node);
			}
		} else if (node.child !== null) {
			node.child.return = node;
			node = node.child;
			continue;
		}

		if (node === finishedWork) {
			return;
		}

		while (node.sibling === null) {
			if (node.return === null || node.return === finishedWork) {
				return;
			}

			if (hostSubtreeRoot === node) {
				hostSubtreeRoot = null;
			}

			node = node.return;
		}

		// 去兄弟节点寻找，重置hostSubtreeRoot
		if (hostSubtreeRoot === node) {
			hostSubtreeRoot = null;
		}

		node.sibling.return = node.return;
		node = node.sibling;
	}
}

// 对当前节点下的所有顶层宿主节点执行隐藏或显示操作
function hideOrUnhideAllChildren(finishedWork: FiberNode, isHidden: boolean) {
	findHostSubtreeRoot(finishedWork, (hostRoot) => {
		const instance = hostRoot.stateNode;
		if (hostRoot.tag === HOST_COMPONENT) {
			isHidden
				? currentHostConfig.hideInstance(instance)
				: currentHostConfig.unhideInstance(instance);
		} else if (hostRoot.tag === HOST_TEXT) {
			isHidden
				? currentHostConfig.hideTextInstance(instance)
				: currentHostConfig.unhideTextInstance(
						instance,
						hostRoot.memoizedProps.content
				  );
		}
	});
}

// 如果有ref，则执行ref(null) 或设置ref.current为null
function safelyDetachRef(current: FiberNode) {
	const ref = current.ref;
	if (ref !== null) {
		if (typeof ref === 'function') {
			ref(null);
		} else {
			ref.current = null;
		}
	}
}

// 如果有ref，则执行ref(stateNode) 或设置ref.current为 stateNode
function safelyAttachRef(fiber: FiberNode) {
	const ref = fiber.ref;
	if (ref !== null) {
		const instance = fiber.stateNode;
		if (typeof ref === 'function') {
			ref(instance);
		} else {
			ref.current = instance;
		}
	}
}

// 执行layout阶段的effect
const commitLayoutEffectsOnFiber = (
	finishedWork: FiberNode,
	root: FiberRootNode
) => {
	const { flags, tag } = finishedWork;

	// 处理ref
	if ((flags & Ref) !== NoFlags && tag === HOST_COMPONENT) {
		// 绑定新的ref
		safelyAttachRef(finishedWork);
		// 去除ref标记
		finishedWork.flags &= ~Ref;
		// TODO：统一调用 useLayoutEffect
	}
};

export const commitMutationEffects = commitEffects(
	'mutation',
	MutationMask | PassiveMask,
	commitMutationEffectsOnFiber
);

export const commitLayoutEffects = commitEffects(
	'layout',
	LayoutMask,
	commitLayoutEffectsOnFiber
);

// 如果当前fiber被标记PassiveEffect，收集到根元素的pendingPassiveEffects
function commitPassiveEffect(
	fiber: FiberNode,
	root: FiberRootNode,
	type: keyof PendingPassiveEffects
) {
	// update unmount
	if (
		fiber.tag !== FUNCTION_COMPONENT ||
		(type === 'update' && (fiber.flags & PassiveEffect) === NoFlags)
	) {
		return;
	}
	const updateQueue = fiber.updateQueue as FCUpdateQueue<any>;
	if (updateQueue !== null) {
		if (updateQueue.lastEffect === null && __DEV__) {
			console.error('当FC存在PassiveEffect flag时，不应该不存在effect');
		}
		root.pendingPassiveEffects[type].push(updateQueue.lastEffect as Effect);
	}
}

// 批量执行effect链表的callback函数
function commitHookEffectList(
	flags: Flags,
	lastEffect: Effect,
	callback: (effect: Effect) => void
) {
	let effect = lastEffect.next as Effect;

	do {
		if ((effect.tag & flags) === flags) {
			callback(effect);
		}
		effect = effect.next as Effect;
	} while (effect !== lastEffect.next);
}

// 批量执行effect的destroy函数，并清除HookHasEffect flag
export function commitHookEffectListUnmount(flags: Flags, lastEffect: Effect) {
	commitHookEffectList(flags, lastEffect, (effect) => {
		const destroy = effect.destroy;
		if (typeof destroy === 'function') {
			destroy();
		}
		effect.tag &= ~HookHasEffect;
	});
}

// 批量执行effect的destroy函数
export function commitHookEffectListDestroy(flags: Flags, lastEffect: Effect) {
	commitHookEffectList(flags, lastEffect, (effect) => {
		const destroy = effect.destroy;
		if (typeof destroy === 'function') {
			destroy();
		}
	});
}

// 批量执行effect的create函数，并记录destroy函数
export function commitHookEffectListCreate(flags: Flags, lastEffect: Effect) {
	commitHookEffectList(flags, lastEffect, (effect) => {
		const create = effect.create;
		if (typeof create === 'function') {
			effect.destroy = create();
		}
	});
}

// 收集要删除的子节点
function recordHostChildrenToDelete(
	childrenToDelete: FiberNode[],
	unmountFiber: FiberNode
) {
	const lastOne = childrenToDelete[childrenToDelete.length - 1];

	if (!lastOne) {
		// 如果还没有记录任何要删除的节点，直接添加当前节点
		childrenToDelete.push(unmountFiber);
	} else {
		// 如果已经有一个节点了，检查当前节点是否是最后一个节点的兄弟
		// 只有在DOM中是连续兄弟关系时，才添加到数组中
		let node = lastOne;
		while (node.sibling !== null) {
			node = node.sibling;
			if (node === unmountFiber) {
				childrenToDelete.push(unmountFiber);
				break;
			}
		}

		// TODO：否则的话单独删除
		childrenToDelete.push(unmountFiber);
	}
}

// 删除子节点
function commitDeletion(childToDelete: FiberNode, root: FiberRootNode) {
	// 这里省略了分组删除的逻辑
	const rootChildrenToDelete: FiberNode[] = [];

	// 递归子树，收集所有要删除的节点
	commitNestedComponent(childToDelete, (unmountFiber) => {
		switch (unmountFiber.tag) {
			case HOST_COMPONENT:
				recordHostChildrenToDelete(rootChildrenToDelete, unmountFiber);
				safelyDetachRef(unmountFiber);
				return;
			case HOST_TEXT:
				recordHostChildrenToDelete(rootChildrenToDelete, unmountFiber);
				return;
			case FUNCTION_COMPONENT:
				commitPassiveEffect(unmountFiber, root, 'unmount');
				return;
			default:
				if (__DEV__) {
					console.warn('未处理的unmount类型', unmountFiber);
				}
		}
	});

	// 移除rootHostComponent的DOM
	if (rootChildrenToDelete.length) {
		const hostParent = getHostParent(childToDelete);
		if (hostParent !== null) {
			rootChildrenToDelete.forEach((node) => {
				currentHostConfig.removeChild(node.stateNode, hostParent);
			});
		}
	}
	childToDelete.return = null;
	childToDelete.child = null;
}

// 递归树（从当前节点往下递 往右往上归）依次调用回调
function commitNestedComponent(
	root: FiberNode,
	onCommitUnmount: (fiber: FiberNode) => void
) {
	let node = root;
	while (true) {
		onCommitUnmount(node);

		if (node.child !== null) {
			// 向下遍历
			node.child.return = node;
			node = node.child;
			continue;
		}
		if (node === root) {
			// 终止条件
			return;
		}
		while (node.sibling === null) {
			if (node.return === null || node.return === root) {
				return;
			}
			// 向上归
			node = node.return;
		}
		node.sibling.return = node.return;
		node = node.sibling;
	}
}

const commitPlacement = (finishedWork: FiberNode) => {
	if (__DEV__) {
		console.warn('执行Placement操作', finishedWork);
	}
	// parent DOM
	const hostParent = getHostParent(finishedWork);

	// host sibling
	const sibling = getHostSibling(finishedWork);

	// finishedWork ~~ DOM append parent DOM
	if (hostParent !== null) {
		insertOrAppendPlacementNodeIntoContainer(finishedWork, hostParent, sibling);
	}
};

// 沿着fiber树【向右向下】递，【向上】归 寻找，找到第一个稳定的host sibling
function getHostSibling(fiber: FiberNode) {
	let node: FiberNode = fiber;

	findSibling: while (true) {
		while (node.sibling === null) {
			const parent = node.return;

			// 没有parent的节点、搜索范围的边界节点 则跳出
			if (
				parent === null ||
				parent.tag === HOST_COMPONENT ||
				parent.tag === HOST_ROOT
			) {
				return null;
			}
			node = parent;
		}
		node.sibling.return = node.return;
		node = node.sibling;

		while (node.tag !== HOST_TEXT && node.tag !== HOST_COMPONENT) {
			// 向下遍历

			// 跳过不稳定的fiber
			if ((node.flags & Placement) !== NoFlags) {
				continue findSibling;
			}
			// 跳过没有child的fiber
			if (node.child === null) {
				continue findSibling;
			} else {
				node.child.return = node;
				node = node.child;
			}
		}

		if ((node.flags & Placement) === NoFlags) {
			return node.stateNode;
		}
	}
}

// 找到 host parent，一直往上找fiber的stateNode
function getHostParent(fiber: FiberNode): Container | null {
	let parent = fiber.return;

	while (parent) {
		const parentTag = parent.tag;
		if (parentTag === HOST_COMPONENT) {
			return parent.stateNode as Container;
		}
		if (parentTag === HOST_ROOT) {
			return (parent.stateNode as FiberRootNode).container;
		}
		parent = parent.return;
	}
	if (__DEV__) {
		console.warn('未找到host parent');
	}
	return null;
}

// 将fiber及其兄弟节点插入到host parent的DOM上
function insertOrAppendPlacementNodeIntoContainer(
	finishedWork: FiberNode,
	hostParent: Container,
	before?: Instance
) {
	// fiber host
	if (finishedWork.tag === HOST_COMPONENT || finishedWork.tag === HOST_TEXT) {
		if (before) {
			currentHostConfig.insertChildToContainer(
				finishedWork.stateNode,
				hostParent,
				before
			);
		} else {
			currentHostConfig.appendChildToContainer(
				hostParent,
				finishedWork.stateNode
			);
		}

		return;
	}
	const child = finishedWork.child;
	// 将要插入节点的兄弟节点也插入到父dom上
	if (child !== null) {
		insertOrAppendPlacementNodeIntoContainer(child, hostParent);
		let sibling = child.sibling;

		while (sibling !== null) {
			insertOrAppendPlacementNodeIntoContainer(sibling, hostParent);
			sibling = sibling.sibling;
		}
	}
}
