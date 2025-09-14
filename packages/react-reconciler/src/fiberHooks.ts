import { Dispatch, Dispatcher } from 'react';
import internals from 'shared/internals';
import { Action, ReactContext, Thenable, Usable } from 'shared';
import { FiberNode } from './fiber';
import { Flags, PassiveEffect } from './fiberFlags';
import {
	Lane,
	NoLane,
	NoLanes,
	mergeLanes,
	removeLanes,
	requestUpdateLane
} from './fiberLanes';
import { HookHasEffect, Passive } from './hookEffectTags';
import {
	basicStateReducer,
	createUpdate,
	createUpdateQueue,
	enqueueUpdate,
	processUpdateQueue,
	Update,
	UpdateQueue
} from './updateQueue';
import { scheduleUpdateOnFiber } from './workLoop';
import { markWipReceivedUpdate } from './beginWork';
import { useContext as readContextOrigin } from './fiberContext';

let currentlyRenderingFiber: FiberNode | null = null; // 内存中正在处理的fiber
let workInProgressHook: Hook | null = null; // 当前正在处理的hook
let currentHook: Hook | null = null; //  【正在处理的fiber 复用的旧fiber】的hook
let renderLane: Lane = NoLane;

const { currentDispatcher } = internals;

function useContext<Value>(context: ReactContext<Value>): Value {
	const consumer = currentlyRenderingFiber as FiberNode;
	return readContextOrigin(consumer, context);
}
interface Hook {
	memoizedState: any;
	updateQueue: unknown;
	next: Hook | null;
	baseState: any;
	baseQueue: Update<any> | null;
}

export interface Effect {
	tag: Flags;
	create: EffectCallback | void;
	destroy: EffectCallback | void;
	deps: HookDeps;
	next: Effect | null;
}

export interface FCUpdateQueue<State> extends UpdateQueue<State> {
	lastEffect: Effect | null;
	lastRenderedState: State;
}

type EffectCallback = () => void;
export type HookDeps = any[] | null;

// 环境准备：设置全局变量（currentlyRenderingFiber, renderLane），并清空 Hook 链表和 effect 队列，为本次渲染做准备。
// 分发 Hook 实现：根据当前是首次渲染（mount） 还是更新（update），切换到对应的 Hook 实现（HooksDispatcherOnMount 或 HooksDispatcherOnUpdate）。这决定了 useState、useEffect 等 Hook 的内部行为。
// 执行组件：调用函数组件 Component(props)。组件内部执行的 Hooks 会通过上一步设置的 currentDispatcher 指向正确的实现。
// 清理现场：重置全局变量，返回组件渲染的子节点（children）。
export function renderWithHooks(
	wip: FiberNode,
	Component: FiberNode['type'],
	lane: Lane
) {
	// 赋值操作
	currentlyRenderingFiber = wip;
	renderLane = lane;

	// 重置 hooks链表
	wip.memoizedState = null;
	// 重置 effect链表
	wip.updateQueue = null;

	const current = wip.alternate;

	if (current !== null) {
		// update
		currentDispatcher.current = HooksDispatcherOnUpdate;
	} else {
		// mount
		currentDispatcher.current = HooksDispatcherOnMount;
	}

	const props = wip.pendingProps;
	// FC render
	const children = Component(props);

	// 重置操作
	currentlyRenderingFiber = null;
	workInProgressHook = null;
	currentHook = null;
	renderLane = NoLane;
	return children;
}

const HooksDispatcherOnMount: Dispatcher = {
	useState: mountState,
	useEffect: mountEffect,
	useRef: mountRef,
	useContext: useContext,
	useMemo: mountMemo,
	useCallback: mountCallback
};

const HooksDispatcherOnUpdate: Dispatcher = {
	useState: updateState,
	useEffect: updateEffect,
	useRef: updateRef,
	useContext: useContext,
	useMemo: updateMemo,
	useCallback: updateCallback
};

// 标记 PassiveEffect
function mountEffect(create: EffectCallback | void, deps: HookDeps | void) {
	// 创建一个hook并添加到 currentlyRenderingFiber.memoizedState（hook链表）
	// const hook: Hook = {
	// 	memoizedState: null,
	// 	updateQueue: null,
	// 	next: null,
	// 	baseQueue: null,
	// 	baseState: null
	// }
	const hook = mountWorkInProgressHook();
	const nextDeps = deps === undefined ? null : deps;
	// 添加 PassiveEffect 标记
	(currentlyRenderingFiber as FiberNode).flags |= PassiveEffect;
	// 创建一个effect并添加到currentlyRenderingFiber.updateQueue.lastEffect(effect循环链表)
	// hook.memoizedState 赋值为effect对象
	// hook.memoizedState = {
	// 	tag: Passive | HookHasEffect,
	// 	create,
	// 	destroy: null,
	// 	deps: nextDeps,
	// 	next: null
	// }
	hook.memoizedState = pushEffect(
		Passive | HookHasEffect,
		create,
		undefined,
		nextDeps
	);
}

function updateEffect(create: EffectCallback | void, deps: HookDeps | void) {
	// 根据旧fiber对应的hook创建一个新的hook，并添加到 currentlyRenderingFiber.memoizedState（hook链表）
	const hook = updateWorkInProgressHook();
	const nextDeps = deps === undefined ? null : deps;
	let destroy: EffectCallback | void;

	if (currentHook !== null) {
		const prevEffect = currentHook.memoizedState as Effect;
		destroy = prevEffect.destroy;

		if (nextDeps !== null) {
			// 浅比较依赖
			const prevDeps = prevEffect.deps;
			if (areHookInputsEqual(nextDeps, prevDeps)) {
				hook.memoizedState = pushEffect(Passive, create, destroy, nextDeps);
				return;
			}
		}
		// 浅比较 不相等
		// 添加 PassiveEffect 标记
		(currentlyRenderingFiber as FiberNode).flags |= PassiveEffect;
		// 创建一个effect并添加到currentlyRenderingFiber.updateQueue.lastEffect(effect循环链表)
		// hook.memoizedState 赋值为effect对象
		hook.memoizedState = pushEffect(
			Passive | HookHasEffect,
			create,
			destroy,
			nextDeps
		);
	}
}

function areHookInputsEqual(nextDeps: HookDeps, prevDeps: HookDeps) {
	if (prevDeps === null || nextDeps === null) {
		return false;
	}
	for (let i = 0; i < prevDeps.length && i < nextDeps.length; i++) {
		if (Object.is(prevDeps[i], nextDeps[i])) {
			continue;
		}
		return false;
	}
	return true;
}

// 构建 currentlyRenderingFiber.updateQueue.lastEffect(effect循环链表)
// 返回新创建的effect

// currentlyRenderingFiber.updateQueue = {
// 	shared: {
// 		pending: null
// 	},
// 	dispatch: null,
//  lastEffect: effect 循环链表,
// }
function pushEffect(
	hookFlags: Flags,
	create: EffectCallback | void,
	destroy: EffectCallback | void,
	deps: HookDeps
): Effect {
	const effect: Effect = {
		tag: hookFlags,
		create,
		destroy,
		deps,
		next: null
	};
	const fiber = currentlyRenderingFiber as FiberNode;
	const updateQueue = fiber.updateQueue as FCUpdateQueue<any>;

	if (updateQueue === null) {
		const updateQueue = createFCUpdateQueue();
		fiber.updateQueue = updateQueue;
		effect.next = effect;
		updateQueue.lastEffect = effect;
	} else {
		// 插入effect
		const lastEffect = updateQueue.lastEffect;
		if (lastEffect === null) {
			effect.next = effect;
			updateQueue.lastEffect = effect;
		} else {
			effect.next = lastEffect.next;
			lastEffect.next = effect;
			updateQueue.lastEffect = effect;
		}
	}
	return effect;
}

// {
// 	shared: {
// 		pending: null
// 	},
// 	dispatch: null,
//  lastEffect: null,
// }
function createFCUpdateQueue<State>() {
	const updateQueue = createUpdateQueue<State>() as FCUpdateQueue<State>;
	updateQueue.lastEffect = null;
	return updateQueue;
}

function mountState<State>(
	initialState: (() => State) | State
): [State, Dispatch<State>] {
	// 创建一个hook并添加到 currentlyRenderingFiber.memoizedState（hook链表）
	// const hook: Hook = {
	// 	memoizedState: null,
	// 	updateQueue: null,
	// 	next: null,
	// 	baseQueue: null,
	// 	baseState: null
	// }
	const hook = mountWorkInProgressHook();
	let memoizedState;
	if (initialState instanceof Function) {
		memoizedState = initialState();
	} else {
		memoizedState = initialState;
	}
	const queue = createFCUpdateQueue<State>();
	hook.updateQueue = queue;
	hook.memoizedState = memoizedState;
	hook.baseState = memoizedState;

	// @ts-ignore
	const dispatch = dispatchSetState.bind(null, currentlyRenderingFiber, queue);
	queue.dispatch = dispatch;
	queue.lastRenderedState = memoizedState;
	// hook = {
	// 	memoizedState: initialState, // initialState是setState传入的参数，如果传入的是函数则为执行后的值
	// 	baseState: initialState
	// 	baseQueue: null,
	// 	updateQueue: {
	// 		shared: {
	// 			pending: null // 所有设置值的操作会作为一个update加入到pending队列中
	// 		},
	// 		dispatch: dispatchSetState.bind(null, currentlyRenderingFiber, hook.updateQueue),
	// 		lastRenderedState: initialState
	// 	},
	// 	next: null,
	// }
	return [memoizedState, dispatch];
}

function updateState<State>(): [State, Dispatch<State>] {
	// 根据旧fiber对应的hook创建一个新的hook，并添加到 currentlyRenderingFiber.memoizedState（hook链表）
	const hook = updateWorkInProgressHook();

	// 计算新state的逻辑
	const queue = hook.updateQueue as FCUpdateQueue<State>;
	const baseState = hook.baseState;

	const pending = queue.shared.pending;
	const current = currentHook as Hook;
	let baseQueue = current.baseQueue;

	// 如果有baseQueue，则将pendingQueue追加到 baseQueue 后面
	// 如果没有baseQueue，则将pendingQueue赋值给 baseQueue
	// 清空 pendingQueue
	if (pending !== null) {
		if (baseQueue !== null) {
			// baseQueue b1 -> b0 -> b1 -> b0
			// pendingQueue b3 -> b2 -> b3 -> b2
			// b0
			const baseFirst = baseQueue.next;
			// b2
			const pendingFirst = pending.next;
			// b1 -> b2
			baseQueue.next = pendingFirst;
			// b3 -> b0
			pending.next = baseFirst;
			// b3 -> b0 -> b1 -> b2 -> b3 -> p0 -> p1 ...
		}
		baseQueue = pending;
		// 保存在current中
		current.baseQueue = pending;
		queue.shared.pending = null;
	}

	if (baseQueue !== null) {
		const prevState = hook.memoizedState;
		const {
			memoizedState,
			baseQueue: newBaseQueue,
			baseState: newBaseState
		} = processUpdateQueue(baseState, baseQueue, renderLane, (update) => {
			// 如果有跳过的update的话，则添加标记
			const skippedLane = update.lane;
			const fiber = currentlyRenderingFiber as FiberNode;
			fiber.lanes = mergeLanes(fiber.lanes, skippedLane);
		});

		// 设置数值变更前后不一致的话，则didReceiveUpdate更新为true
		if (!Object.is(prevState, memoizedState)) {
			markWipReceivedUpdate();
		}

		hook.memoizedState = memoizedState;
		hook.baseState = newBaseState;
		hook.baseQueue = newBaseQueue;

		queue.lastRenderedState = memoizedState;
	}

	// hook = {
	// 	memoizedState: // 计算出来的state（优先级不够的update会被跳过）
	// 	baseState: // 优先级不够的update被跳过前已经计算出来的值
	// 	baseQueue: null, // 优先级不够的update及其后续update的队列
	// 	updateQueue: {
	// 		shared: {
	// 			pending: null
	// 		},
	// 		dispatch: dispatchSetState.bind(null, currentlyRenderingFiber, hook.updateQueue),
	// 		lastRenderedState: initialState
	// 	},
	// 	next: null,
	// }

	return [hook.memoizedState, queue.dispatch as Dispatch<State>];
}

// 根据旧fiber对应的hook创建一个新的hook，并添加到currentlyRenderingFiber.memoizedState（hook链表）
// 返回新hook
function updateWorkInProgressHook(): Hook {
	// TODO render阶段触发的更新
	let nextCurrentHook: Hook | null;

	if (currentHook === null) {
		// nextCurrentHook 赋值为 currentlyRenderingFiber.alternate.memoizedState
		const current = (currentlyRenderingFiber as FiberNode).alternate;
		if (current !== null) {
			nextCurrentHook = current.memoizedState;
		} else {
			nextCurrentHook = null;
		}
	} else {
		// 有currentHook的话，nextCurrentHook为下一个hook
		nextCurrentHook = currentHook.next;
	}

	currentHook = nextCurrentHook as Hook;
	// 复用旧fiber的hook
	const newHook: Hook = {
		memoizedState: currentHook.memoizedState,
		updateQueue: currentHook.updateQueue,
		baseQueue: currentHook.baseQueue,
		baseState: currentHook.baseState,
		next: null
	};
	if (workInProgressHook === null) {
		// mount时 第一个hook
		if (currentlyRenderingFiber === null) {
			throw new Error('请在函数组件内调用hook');
		} else {
			workInProgressHook = newHook;
			currentlyRenderingFiber.memoizedState = workInProgressHook;
		}
	} else {
		// mount时 后续的hook
		workInProgressHook.next = newHook;
		workInProgressHook = newHook;
	}
	return workInProgressHook;
}

function mountRef<T>(initialValue: T): { current: T } {
	const hook = mountWorkInProgressHook();
	const ref = { current: initialValue };
	hook.memoizedState = ref;
	return ref;
}

function updateRef<T>(initialValue: T): { current: T } {
	const hook = updateWorkInProgressHook();
	return hook.memoizedState;
}

// 函数组件中 const [data, setData] = useState(0)，则setData时会
// 创建一个action为setData的update，并将update添加到hook.updateQueue.shared.pending
// 调度更新
function dispatchSetState<State>(
	fiber: FiberNode,
	updateQueue: FCUpdateQueue<State>,
	action: Action<State>
) {
	const lane = requestUpdateLane();
	// {
	// 	action, // action 为setState传入的参数
	// 	lane,
	// 	next: null,
	// 	hasEagerState: false,
	// 	eagerState: null
	// }
	const update = createUpdate(action, lane);

	// eager策略：在调度更新之前，提前计算出新的状态，如果发现新状态和旧状态相同，就跳过后续的渲染工作，避免不必要的计算和渲染。
	const current = fiber.alternate;
	if (
		fiber.lanes === NoLanes &&
		(current === null || current.lanes === NoLanes)
	) {
		const currentState = updateQueue.lastRenderedState;
		const eagerState = basicStateReducer(currentState, action);
		update.hasEagerState = true;
		update.eagerState = eagerState;

		if (Object.is(currentState, eagerState)) {
			// 如果计算后的值和上一次渲染的值相同，则只添加update，不调度更新
			enqueueUpdate(updateQueue, update, fiber, NoLane);
			// 命中eagerState
			if (__DEV__) {
				console.warn('命中eagerState', fiber);
			}
			return;
		}
	}

	// hook.updateQueue.shared.pending（update循环链表）往后加一个update
	enqueueUpdate(updateQueue, update, fiber, lane);

	// 调度更新
	scheduleUpdateOnFiber(fiber, lane);
}

// 创建一个hook并添加到 currentlyRenderingFiber.memoizedState（hook链表）
// 返回新hook
function mountWorkInProgressHook(): Hook {
	const hook: Hook = {
		memoizedState: null,
		updateQueue: null,
		next: null,
		baseQueue: null,
		baseState: null
	};
	if (workInProgressHook === null) {
		// mount时 第一个hook
		if (currentlyRenderingFiber === null) {
			throw new Error('请在函数组件内调用hook');
		} else {
			workInProgressHook = hook;
			currentlyRenderingFiber.memoizedState = workInProgressHook;
		}
	} else {
		// mount时 后续的hook
		workInProgressHook.next = hook;
		workInProgressHook = hook;
	}
	return workInProgressHook;
}

// 跳过这个 Fiber 节点上 Hooks 的重新计算，直接复用上一次的结果
export function bailoutHook(wip: FiberNode, renderLane: Lane) {
	const current = wip.alternate as FiberNode;
	wip.updateQueue = current.updateQueue;
	wip.flags &= ~PassiveEffect;

	current.lanes = removeLanes(current.lanes, renderLane);
}

function mountCallback<T>(callback: T, deps: HookDeps | undefined) {
	// 创建一个hook并添加到 currentlyRenderingFiber.memoizedState（hook链表）
	const hook = mountWorkInProgressHook();
	const nextDeps = deps === undefined ? null : deps;
	// 将函数和依赖项存储于hook.memoizedState
	hook.memoizedState = [callback, nextDeps];
	return callback;
}

function updateCallback<T>(callback: T, deps: HookDeps | undefined) {
	// 根据旧fiber对应的hook创建一个新的hook，并添加到 currentlyRenderingFiber.memoizedState（hook链表）
	const hook = updateWorkInProgressHook();
	const nextDeps = deps === undefined ? null : deps;
	const prevState = hook.memoizedState;

	if (nextDeps !== null) {
		const prevDeps = prevState[1];
		// 浅比较新的依赖项和旧的依赖项，如果相等的话返回旧函数
		if (areHookInputsEqual(nextDeps, prevDeps)) {
			return prevState[0];
		}
	}
	// 如果依赖项不相等，则更新memoizedState
	hook.memoizedState = [callback, nextDeps];
	return callback;
}

function mountMemo<T>(nextCreate: () => T, deps: HookDeps | undefined) {
	// 创建一个hook并添加到 currentlyRenderingFiber.memoizedState（hook链表）
	const hook = mountWorkInProgressHook();
	const nextDeps = deps === undefined ? null : deps;
	// 将计算后的初始值和依赖项存储于hook.memoizedState
	const nextValue = nextCreate();
	hook.memoizedState = [nextValue, nextDeps];
	return nextValue;
}

function updateMemo<T>(nextCreate: () => T, deps: HookDeps | undefined) {
	// 根据旧fiber对应的hook创建一个新的hook，并添加到 currentlyRenderingFiber.memoizedState（hook链表）
	const hook = updateWorkInProgressHook();
	const nextDeps = deps === undefined ? null : deps;
	const prevState = hook.memoizedState;

	if (nextDeps !== null) {
		const prevDeps = prevState[1];
		// 浅比较新的依赖项和旧的依赖项，如果相等的话返回旧值
		if (areHookInputsEqual(nextDeps, prevDeps)) {
			return prevState[0];
		}
	}
	// 如果依赖项不相等，则重新计算值，并更新memoizedState
	const nextValue = nextCreate();
	hook.memoizedState = [nextValue, nextDeps];
	return nextValue;
}
