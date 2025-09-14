import {
	Props,
	Key,
	Ref,
	ReactElementType,
	Wakeable,
	ElementType
} from 'shared';
import {
	CONTEXT_PROVIDER,
	FRAGMENT,
	FUNCTION_COMPONENT,
	HOST_COMPONENT,
	WorkTag,
	MEMO_COMPONENT
} from './workTags';
import { Flags, NoFlags } from './fiberFlags';
import type { Container } from './hostConfig';
import { Lane, Lanes, NoLane, NoLanes } from './fiberLanes';
import { Effect } from './fiberHooks';
import { CallbackNode } from 'scheduler';
import { REACT_MEMO_TYPE, REACT_PROVIDER_TYPE } from 'shared';
import { ContextItem } from './fiberContext';

interface FiberDependencies<Value> {
	firstContext: ContextItem<Value> | null;
	lanes: Lanes;
}

export class FiberNode {
	// 作为静态数据结构的属性
	type: ElementType;
	tag: WorkTag;
	pendingProps: Props; // 待处理的 props，包含 children、className、style、事件处理函数等
	key: Key;
	stateNode: any;
	ref: Ref | null;

	// 构成树状结构
	return: FiberNode | null; // 父节点
	sibling: FiberNode | null;
	child: FiberNode | null;
	index: number; // 当前节点在兄弟节点的索引

	// 作为工作单元（）
	memoizedProps: Props | null; // 上一次渲染的 props
	memoizedState: any; // 上一次渲染的状态
	alternate: FiberNode | null; // 备份节点
	flags: Flags; // 标记需要执行的副作用
	subtreeFlags: Flags; // 子树中需要执行的副作用
	updateQueue: unknown; // 更新队列
	deletions: FiberNode[] | null; // 需要删除的子节点

	lanes: Lanes;
	childLanes: Lanes;

	// 如果当前节点是一个ContextProvider组件，则使用dependencies记录使用了 Context（如useContext）的fiber节点。
	dependencies: FiberDependencies<any> | null;

	constructor(tag: WorkTag, pendingProps: Props, key: Key) {
		this.tag = tag;
		this.key = key || null;
		this.stateNode = null;
		this.type = null;

		this.return = null;
		this.sibling = null;
		this.child = null;
		this.index = 0;

		this.ref = null;

		this.pendingProps = pendingProps;
		this.memoizedProps = null;
		this.memoizedState = null;
		this.updateQueue = null;

		this.alternate = null;

		this.flags = NoFlags;
		this.subtreeFlags = NoFlags;
		this.deletions = null;

		this.lanes = NoLanes;
		this.childLanes = NoLanes;

		this.dependencies = null;
	}
}

export interface PendingPassiveEffects {
	unmount: Effect[];
	update: Effect[];
}

export class FiberRootNode {
	container: Container; // React树的根DOM节点，如document.getElementById('root')
	current: FiberNode; // 当前正在处理的 Fiber 节点
	finishedWork: FiberNode | null; // 已完成的 Fiber 树
	pendingLanes: Lanes; // 待处理的优先级
	finishedLane: Lane; // 已完成的优先级
	suspendedLanes: Lanes;
	pingedLanes: Lanes;
	pendingPassiveEffects: PendingPassiveEffects;

	callbackNode: CallbackNode | null; // 调度回调节点
	callbackPriority: Lane; // 回调优先级

	pingCache: WeakMap<Wakeable<any>, Set<Lane>> | null;

	constructor(container: Container, hostRootFiber: FiberNode) {
		this.container = container;
		this.current = hostRootFiber;
		hostRootFiber.stateNode = this;
		this.finishedWork = null;
		this.pendingLanes = NoLanes;
		this.suspendedLanes = NoLanes;
		this.pingedLanes = NoLanes;
		this.finishedLane = NoLane;

		this.callbackNode = null;
		this.callbackPriority = NoLane;

		this.pendingPassiveEffects = {
			unmount: [],
			update: []
		};

		this.pingCache = null;
	}
}

export const createWorkInProgress = (
	current: FiberNode,
	pendingProps: Props
): FiberNode => {
	let wip = current.alternate;
	if (wip === null) {
		// mount
		wip = new FiberNode(current.tag, pendingProps, current.key);
		wip.stateNode = current.stateNode;

		wip.alternate = current;
		current.alternate = wip;
	} else {
		// update
		wip.pendingProps = pendingProps;
		wip.flags = NoFlags;
		wip.subtreeFlags = NoFlags;
		wip.deletions = null;
	}
	wip.type = current.type as ElementType;
	wip.updateQueue = current.updateQueue;
	wip.child = current.child;
	wip.memoizedProps = current.memoizedProps;
	wip.memoizedState = current.memoizedState;
	wip.ref = current.ref;

	wip.lanes = current.lanes;
	wip.childLanes = current.childLanes;

	const currentDeps = current.dependencies;
	wip.dependencies =
		currentDeps === null
			? null
			: {
					lanes: currentDeps.lanes,
					firstContext: currentDeps.firstContext
			  };

	return wip;
};

export function createFiberFromElement(element: ReactElementType): FiberNode {
	const { type, key, props, ref } = element;
	let fiberTag: WorkTag = FUNCTION_COMPONENT;

	if (typeof type === 'string') {
		fiberTag = HOST_COMPONENT;
	} else if (typeof type === 'object' && type !== null) {
		switch (type.$$typeof) {
			case REACT_PROVIDER_TYPE:
				fiberTag = CONTEXT_PROVIDER;
				break;
			case REACT_MEMO_TYPE:
				fiberTag = MEMO_COMPONENT;
				break;
			default:
				console.warn('未定义的type类型', element);
				break;
		}
	} else if (typeof type !== 'function' && __DEV__) {
		console.warn('为定义的type类型', element);
	}
	const fiber = new FiberNode(fiberTag, props, key);
	fiber.type = type as ElementType;
	fiber.ref = ref;
	return fiber;
}

export function createFiberFromFragment(elements: any[], key: Key): FiberNode {
	const fiber = new FiberNode(FRAGMENT, elements as unknown as Props, key);
	return fiber;
}
