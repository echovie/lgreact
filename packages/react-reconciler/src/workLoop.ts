import { currentHostConfig } from './hostConfig';
import { beginWork } from './beginWork';
import {
	commitHookEffectListCreate,
	commitHookEffectListDestroy,
	commitHookEffectListUnmount,
	commitLayoutEffects,
	commitMutationEffects
} from './commitWork';
import { completeWork } from './completeWork';
import {
	FiberNode,
	FiberRootNode,
	PendingPassiveEffects,
	createWorkInProgress
} from './fiber';
import { MutationMask, NoFlags, PassiveMask } from './fiberFlags';
import {
	getNextLane,
	Lane,
	lanesToSchedulerPriority,
	markRootFinished,
	markRootSuspended,
	mergeLanes,
	NoLane,
	SyncLane
} from './fiberLanes';
import { flushSyncCallbacks, scheduleSyncCallback } from './syncTaskQueue';
import { HOST_ROOT } from './workTags';
import {
	unstable_scheduleCallback as scheduleCallback,
	unstable_NormalPriority as NormalPriority,
	unstable_shouldYield,
	unstable_cancelCallback
} from 'scheduler';
import { HookHasEffect, Passive } from './hookEffectTags';

let workInProgress: FiberNode | null = null;
let wipRootRenderLane: Lane = NoLane;
let rootDoesHasPassiveEffects = false;

const RootInProgress = 0; // 工作中的状态
const RootInComplete = 1; // 中断状态
const RootCompleted = 2; // 完成状态

let workInProgressRootExitStatus: number = RootInProgress;

// 初始化数据
function prepareFreshStack(root: FiberRootNode, lane: Lane) {
	root.finishedLane = NoLane;
	root.finishedWork = null;
	workInProgress = createWorkInProgress(root.current, {});
	wipRootRenderLane = lane;

	workInProgressRootExitStatus = RootInProgress;
}

export function scheduleUpdateOnFiber(fiber: FiberNode, lane: Lane) {
	// 从当前fiber往上找到rootFiber，fiber.childLanes 和 current.childLanes 添加新lane
	const root = markUpdateLaneFromFiberToRoot(fiber, lane);
	// 标记FiberRootNode的pendingLanes 添加新lane
	markRootUpdated(root, lane);
	// 调度FiberRootNode的更新
	ensureRootIsScheduled(root);
}

// 1. 检查清理：如果FiberRootNode.pendingLanes为NoLane（所有lane被处理完），就取消旧任务。
// 2. 性能优化：如果需要调度更新的任务的lane和正在调度更新的任务的lane相同，就直接返回，避免重复调度。
// 		比如在一个函数中多个setState调用，其实之后调度一次更新。
// 3. 取消旧任务然后立即调度新任务：同步更新（如用户点击）：用微任务立即执行; 异步更新（如数据加载）：用宏任务调度，可被中断。
export function ensureRootIsScheduled(root: FiberRootNode) {
	const updateLane = getNextLane(root);
	const existingCallback = root.callbackNode;

	// FiberRootNode.pendingLanes为NoLane，取消任何之前已经存在的调度任务，防止不必要的渲染工作。
	if (updateLane === NoLane) {
		if (existingCallback !== null) {
			unstable_cancelCallback(existingCallback);
		}
		root.callbackNode = null;
		root.callbackPriority = NoLane;
		return;
	}

	const curPriority = updateLane;
	const prevPriority = root.callbackPriority;

	// 当前任务优先级和之前的任务优先级相同，则不需要重新调度
	if (curPriority === prevPriority) {
		return;
	}

	// 取消旧任务然后立即调度新任务
	// 因为新旧任务的优先级不同，需要确保最高优先级的更新得到及时处理。
	if (existingCallback !== null) {
		unstable_cancelCallback(existingCallback);
	}
	let newCallbackNode = null;

	if (__DEV__) {
		console.log(
			`在${updateLane === SyncLane ? '微' : '宏'}任务中调度，优先级：`,
			updateLane
		);
	}

	if (updateLane === SyncLane) {
		// 同步优先级 用微任务调度
		// 创建一个同步任务，然后再统一执行所有的同步任务
		scheduleSyncCallback(() => performSyncWorkOnRoot(root));
		currentHostConfig.scheduleMicroTask(flushSyncCallbacks);
	} else {
		// 其他优先级 用宏任务调度
		const schedulerPriority = lanesToSchedulerPriority(updateLane);
		newCallbackNode = scheduleCallback(
			schedulerPriority,
			// @ts-ignore
			performConcurrentWorkOnRoot.bind(null, root)
		);
	}
	root.callbackNode = newCallbackNode;
	root.callbackPriority = curPriority;
}

// FiberRootNode.pendingLanes 添加新lane
export function markRootUpdated(root: FiberRootNode, lane: Lane) {
	root.pendingLanes = mergeLanes(root.pendingLanes, lane);
}

// 从当前fiber往上找到hostRootFiber，fiber.childLanes 和 current.childLanes 添加新lane
export function markUpdateLaneFromFiberToRoot(fiber: FiberNode, lane: Lane) {
	let node = fiber;
	let parent = node.return;
	while (parent !== null) {
		parent.childLanes = mergeLanes(parent.childLanes, lane);
		const alternate = parent.alternate;
		if (alternate !== null) {
			alternate.childLanes = mergeLanes(alternate.childLanes, lane);
		}

		node = parent;
		parent = node.return;
	}
	// 如果是hostRootFiber，则返回FiberRootNode
	if (node.tag === HOST_ROOT) {
		return node.stateNode;
	}
	return null;
}

// 1. 执行副作用，在开始新一轮渲染前，先执行完所有上一次渲染遗留的 useEffect 回调函数
// 2. render阶段，采用异步可中断的方式执行，直到完成或被中断；
// 如果被中断则调度下次执行，如果完成则进入commit阶段。
// 3. commit阶段
function performConcurrentWorkOnRoot(
	root: FiberRootNode,
	didTimeout: boolean
): any {
	// 保证useEffect回调执行
	const curCallback = root.callbackNode;
	// 在开始新一轮渲染前，确保所有来自上一次渲染的副作用（主要是 useEffect 的回调）都已经执行完毕
	const didFlushPassiveEffect = flushPassiveEffects(root.pendingPassiveEffects);
	if (didFlushPassiveEffect) {
		if (root.callbackNode !== curCallback) {
			return null;
		}
	}

	const lane = getNextLane(root);
	const curCallbackNode = root.callbackNode;
	if (lane === NoLane) {
		return null;
	}
	const needSync = lane === SyncLane || didTimeout;
	// render阶段
	const exitStatus = renderRoot(root, lane, !needSync);

	switch (exitStatus) {
		// 可以因为时间片用尽或有更高优先级的任务需要处理，导致被中断中断
		case RootInComplete:
			if (root.callbackNode !== curCallbackNode) {
				return null;
			}
			ensureRootIsScheduled(root);
			return null;
		case RootCompleted:
			const finishedWork = root.current.alternate;
			root.finishedWork = finishedWork;
			root.finishedLane = lane;
			wipRootRenderLane = NoLane;
			commitRoot(root);
			break;
		default:
			if (__DEV__) {
				console.error('还未实现的并发更新结束状态');
			}
	}
}

function performSyncWorkOnRoot(root: FiberRootNode) {
	// 获取优先级最高的Lane
	const nextLane = getNextLane(root);

	const exitStatus = renderRoot(root, nextLane, false);

	switch (exitStatus) {
		case RootCompleted:
			const finishedWork = root.current.alternate;
			root.finishedWork = finishedWork;
			root.finishedLane = nextLane;
			wipRootRenderLane = NoLane;
			commitRoot(root);
			break;
		default:
			if (__DEV__) {
				console.error('还未实现的同步更新结束状态');
			}
			break;
	}
}

let c = 0;

function renderRoot(root: FiberRootNode, lane: Lane, shouldTimeSlice: boolean) {
	if (__DEV__) {
		console.log(`开始${shouldTimeSlice ? '并发' : '同步'}更新`, root);
	}

	if (wipRootRenderLane !== lane) {
		// 初始化
		prepareFreshStack(root, lane);
		// throw new Error('renderRoot被调用时wipRootRenderLane不应该是NoLane');
	}

	do {
		try {
			shouldTimeSlice ? workLoopConcurrent() : workLoopSync();
			break;
		} catch (e) {
			if (__DEV__) {
				console.warn('workLoop发生错误', e);
			}
			c++;
			if (c > 20) {
				console.warn('break!');
				break;
			}
		}
	} while (true);

	if (workInProgressRootExitStatus !== RootInProgress) {
		return workInProgressRootExitStatus;
	}

	// 中断执行
	if (shouldTimeSlice && workInProgress !== null) {
		return RootInComplete;
	}
	// render阶段执行完
	if (!shouldTimeSlice && workInProgress !== null && __DEV__) {
		console.error(`render阶段结束时wip不应该不是null`);
	}
	return RootCompleted;
}

// 1. 清理与重置：清理临时状态（FiberRootNode上的finishedWork、finishedLane），标记任务完成（清除FiberRootNode相关的lane）。
// 2. 安排副作用：异步调度所有的useEffect的调用（不阻塞浏览器绘制）。
// 3. 操作 DOM：同步执行三个子阶段，直接修改DOM：
// beforeMutation：DOM变更前的准备工作，如同步调用getSnapshotBeforeUpdate等。
// mutation：核心阶段，对所有有标记的fiber进行处理，包括创建、更新、删除DOM节点。
// layout：DOM变更后立即同步执行的操作，如同步调用所有的useLayoutEffect等。
// 4. 调度下次更新
function commitRoot(root: FiberRootNode) {
	const finishedWork = root.finishedWork;

	if (finishedWork === null) {
		return;
	}

	if (__DEV__) {
		console.warn('commit阶段开始', finishedWork);
	}
	const lane = root.finishedLane;

	if (lane === NoLane && __DEV__) {
		console.error('commit阶段finishedLane不应该是NoLane');
	}

	// 重置
	root.finishedWork = null;
	root.finishedLane = NoLane;

	markRootFinished(root, lane);

	if (
		(finishedWork.flags & PassiveMask) !== NoFlags ||
		(finishedWork.subtreeFlags & PassiveMask) !== NoFlags
	) {
		if (!rootDoesHasPassiveEffects) {
			rootDoesHasPassiveEffects = true;
			// 调度副作用
			scheduleCallback(NormalPriority, () => {
				// 执行副作用
				flushPassiveEffects(root.pendingPassiveEffects);
				return;
			});
		}
	}

	// 判断是否存在3个子阶段需要执行的操作
	const subtreeHasEffect =
		(finishedWork.subtreeFlags & (MutationMask | PassiveMask)) !== NoFlags;
	const rootHasEffect =
		(finishedWork.flags & (MutationMask | PassiveMask)) !== NoFlags;

	if (subtreeHasEffect || rootHasEffect) {
		// 递归树，核心阶段，对所有有标记的fiber进行处理，包括创建、更新、删除DOM节点。
		commitMutationEffects(finishedWork, root);

		root.current = finishedWork;

		// 阶段3/3:Layout
		commitLayoutEffects(finishedWork, root);
	} else {
		root.current = finishedWork;
	}

	rootDoesHasPassiveEffects = false;
	ensureRootIsScheduled(root);
}

function flushPassiveEffects(pendingPassiveEffects: PendingPassiveEffects) {
	let didFlushPassiveEffect = false;
	pendingPassiveEffects.unmount.forEach((effect) => {
		didFlushPassiveEffect = true;
		commitHookEffectListUnmount(Passive, effect);
	});
	pendingPassiveEffects.unmount = [];

	pendingPassiveEffects.update.forEach((effect) => {
		didFlushPassiveEffect = true;
		commitHookEffectListDestroy(Passive | HookHasEffect, effect);
	});
	pendingPassiveEffects.update.forEach((effect) => {
		didFlushPassiveEffect = true;
		commitHookEffectListCreate(Passive | HookHasEffect, effect);
	});
	pendingPassiveEffects.update = [];

	// 调度所有的同步任务
	flushSyncCallbacks();
	return didFlushPassiveEffect;
}

function workLoopSync() {
	while (workInProgress !== null) {
		performUnitOfWork(workInProgress);
	}
}

// 如果有正在构建的fiber树且时间切片没用尽，则继续构建fiber树
function workLoopConcurrent() {
	while (workInProgress !== null && !unstable_shouldYield()) {
		performUnitOfWork(workInProgress);
	}
}

function performUnitOfWork(fiber: FiberNode) {
	// 调用beginWork去生成子fiber节点
	const next = beginWork(fiber, wipRootRenderLane);
	//  fiber.pendingProps 赋值给 fiber.memoizedProps;
	fiber.memoizedProps = fiber.pendingProps;

	if (next === null) {
		// 无子节点，则进入归的流程
		completeUnitOfWork(fiber);
	} else {
		// 如果有子节点，则继续递则节点
		workInProgress = next;
	}
}

// 往右往上归 的时候调用completeWork
function completeUnitOfWork(fiber: FiberNode) {
	let node: FiberNode | null = fiber;

	do {
		// 将子节点的dom插入到父节点的stateNode中和将flags和lanes 冒泡到父节点
		completeWork(node);
		const sibling = node.sibling;

		if (sibling !== null) {
			workInProgress = sibling;
			return;
		}
		node = node.return;
		workInProgress = node;
	} while (node !== null);
}
