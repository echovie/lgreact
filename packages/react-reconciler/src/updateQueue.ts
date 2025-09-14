import { Dispatch } from 'react';
import { Action } from 'shared';
import { isSubsetOfLanes, Lane, mergeLanes, NoLane } from './fiberLanes';
import { FiberNode } from './fiber';

export interface Update<State> {
	action: Action<State>;
	lane: Lane;
	next: Update<any> | null;
	hasEagerState: boolean;
	eagerState: State | null;
}

export interface UpdateQueue<State> {
	shared: {
		pending: Update<State> | null;
	};
	dispatch: Dispatch<State> | null;
}

export const createUpdate = <State>(
	action: Action<State>,
	lane: Lane,
	hasEagerState = false,
	eagerState = null
): Update<State> => {
	return {
		action,
		lane,
		next: null,
		hasEagerState,
		eagerState
	};
};

export const createUpdateQueue = <State>() => {
	return {
		shared: {
			pending: null
		},
		dispatch: null
	} as UpdateQueue<State>;
};

export const enqueueUpdate = <State>(
	updateQueue: UpdateQueue<State>,
	update: Update<State>,
	fiber: FiberNode,
	lane: Lane
) => {
	const pending = updateQueue.shared.pending;
	if (pending === null) {
		// pending = a -> a
		update.next = update;
	} else {
		// pending = b -> a -> b -> a ...

		// pending = c -> a -> b -> a ...
		update.next = pending.next;
		// pending = c -> a -> b -> c -> a -> b -> c
		pending.next = update;
	}
	updateQueue.shared.pending = update;

	fiber.lanes = mergeLanes(fiber.lanes, lane);
	const alternate = fiber.alternate;
	if (alternate !== null) {
		alternate.lanes = mergeLanes(alternate.lanes, lane);
	}
};

export function basicStateReducer<State>(
	state: State,
	action: Action<State>
): State {
	if (action instanceof Function) {
		// baseState 1 update (x) => 4x -> memoizedState 4
		return action(state);
	} else {
		// baseState 1 update 2 -> memoizedState 2
		return action;
	}
}

export const processUpdateQueue = <State>(
	baseState: State,
	pendingUpdate: Update<State> | null,
	renderLane: Lane,
	onSkipUpdate?: <State>(update: Update<State>) => void // 跳过update时调用的回调
): {
	memoizedState: State; // 计算没有update被跳过的值
	baseState: State; // 第一个被跳过的update的值
	baseQueue: Update<State> | null; // 第一个被跳过的update的后续update
} => {
	const result: ReturnType<typeof processUpdateQueue<State>> = {
		memoizedState: baseState,
		baseState,
		baseQueue: null
	};

	if (pendingUpdate !== null) {
		// 第一个update
		const first = pendingUpdate.next;
		let pending = pendingUpdate.next as Update<any>;

		let newBaseState = baseState; // 上次的memoizedState值
		let newState = baseState; // 上次的memoizedState值
		let newBaseQueueFirst: Update<State> | null = null;
		let newBaseQueueLast: Update<State> | null = null;

		do {
			const updateLane = pending.lane;
			if (!isSubsetOfLanes(renderLane, updateLane)) {
				// 优先级不够 被跳过
				const clone = createUpdate(pending.action, pending.lane);

				onSkipUpdate?.(clone);

				// 是不是第一个被跳过的
				if (newBaseQueueFirst === null) {
					// first u0 last = u0
					newBaseQueueFirst = clone;
					newBaseQueueLast = clone;
					newBaseState = newState;
				} else {
					// first u0 -> u1 -> u2
					// last u2
					(newBaseQueueLast as Update<State>).next = clone;
					newBaseQueueLast = clone;
				}
			} else {
				// 优先级足够
				if (newBaseQueueLast !== null) {
					const clone = createUpdate(pending.action, NoLane);
					newBaseQueueLast.next = clone;
					newBaseQueueLast = clone;
				}

				// 计算新状态值
				const action = pending.action;
				if (pending.hasEagerState) {
					newState = pending.eagerState;
				} else {
					newState = basicStateReducer(baseState, action);
				}
			}
			pending = pending.next as Update<any>;
		} while (pending !== first);

		if (newBaseQueueLast === null) {
			// 本次计算没有update被跳过
			newBaseState = newState;
		} else {
			// 形成环状
			newBaseQueueLast.next = newBaseQueueFirst;
		}
		result.memoizedState = newState; // 计算没有update被跳过的值
		result.baseState = newBaseState; // 第一个被跳过的update的值

		// 维护一个待更新队列
		// U1 (高优先级) → U2 (低优先级，被跳过) → U3 (高优先级)
		// baseQueue 计算过程
		// U1：优先级足够 → 处理，计算新状态 S1
		// U2：优先级不够 → 跳过，添加到跳过队列
		// U3：优先级足够 → 处理，基于S1计算得到S3，同时克隆U3到跳过队列（为了维护顺序）
		result.baseQueue = newBaseQueueLast;
	}
	return result;
};
