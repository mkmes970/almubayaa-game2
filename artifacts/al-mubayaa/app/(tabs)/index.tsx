import { Capacitor } from '@capacitor/core';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BOX_ORDER,
  PLAYER_BOXES,
  addEliminationBeads,
  createEmptyBoard,
  createEmptyWarehouses,
  createEmptyBoxLossHistory,
  createInitialBoard,
  createInitialBoxOwners,
  findWinner,
  firstPlayerWithSeeds,
  getRoundStarter,
  nextPlayerWithSeeds,
  simulateMove,
  simulateRoundTwoMove,
} from '@/gameEngine';
import type {
  Board,
  BoxLossHistory,
  BoxOwners,
  BoxId,
  MoveAction,
  PlayerId,
  Warehouses,
} from '@/gameEngine';
import { useColors } from '@/hooks/useColors';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';

// The browser preview has no system bars, so it simulates them. The APK has real ones.
const isBrowserPreview =
  Platform.OS === 'web' && !Capacitor.isNativePlatform();
const TOP_BOXES: readonly BoxId[] = ['A3', 'A2', 'A1'];
const WAREHOUSE_ORDER: readonly PlayerId[] = ['A', 'B', 'C'];
const ANIMATION_STEP_MS = 280;
const FAST_ANIMATION_STEP_MS = 170;
type GamePhase =
  | 'round1'
  | 'round-finished'
  | 'round-setup'
  | 'round-auction'
  | 'round-play'
  | 'winner';
type PlayerNames = Record<PlayerId, string>;

function getPlayerColor(
  player: PlayerId,
  colors: ReturnType<typeof useColors>,
): string {
  return player === 'A'
    ? colors.playerA
    : player === 'B'
      ? colors.playerB
      : colors.playerC;
}

function normalizePurchaseAmount(value: string): string {
  return value
    .replace(/[٠-٩]/g, (digit) =>
      String(digit.charCodeAt(0) - '٠'.charCodeAt(0)),
    )
    .replace(/[۰-۹]/g, (digit) =>
      String(digit.charCodeAt(0) - '۰'.charCodeAt(0)),
    )
    .replace(/[^0-9]/g, '')
    .slice(0, 12);
}

type ScoreBoxProps = {
  box: BoxId;
  score: number;
  player: PlayerId;
  owner: PlayerId;
  ownerName: string;
  activePlayer: PlayerId;
  pendingBox: BoxId | null;
  flashBox: BoxId | null;
  canInteract: boolean;
  isSetupSelectable: boolean;
  isAuctionSelectable: boolean;
  isAnimating: boolean;
  onPress: (box: BoxId) => void;
};

function ScoreBox({
  box,
  score,
  player,
  owner,
  ownerName,
  activePlayer,
  pendingBox,
  flashBox,
  canInteract,
  isSetupSelectable,
  isAuctionSelectable,
  isAnimating,
  onPress,
}: ScoreBoxProps) {
  const colors = useColors();
  const blinkOpacity = useRef(new Animated.Value(1)).current;
  const isActivePlayer = owner === activePlayer;
  const isBlinking = pendingBox === box;
  const isFlashing = flashBox === box;
  const isOwnedByAnotherPlayer = owner !== player;
  const isHighlighted =
    isActivePlayer ||
    isBlinking ||
    isFlashing ||
    isSetupSelectable ||
    isAuctionSelectable;
  const disabled =
    !canInteract || isAnimating || (pendingBox !== null && !isBlinking);

  useEffect(() => {
    if (!isBlinking) {
      blinkOpacity.stopAnimation();
      blinkOpacity.setValue(1);
      return;
    }

    const blink = Animated.loop(
      Animated.sequence([
        Animated.timing(blinkOpacity, {
          toValue: 0.18,
          duration: 420,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: false,
        }),
        Animated.timing(blinkOpacity, {
          toValue: 1,
          duration: 420,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: false,
        }),
      ]),
    );
    blink.start();

    return () => blink.stop();
  }, [blinkOpacity, isBlinking]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${score} حبات، الملكية للاعب ${ownerName}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => onPress(box)}
      style={({ pressed }) => [
        styles.scoreBox,
        {
          backgroundColor: isFlashing
            ? colors.destructive
            : isBlinking
              ? colors.accent
              : isAuctionSelectable || isSetupSelectable
                ? colors.accent
                : colors.tile,
          borderColor: isFlashing
            ? colors.destructive
            : isOwnedByAnotherPlayer
              ? getPlayerColor(owner, colors)
              : isHighlighted
                ? colors.primary
                : colors.tileBorder,
          borderWidth:
            isFlashing || isBlinking || isOwnedByAnotherPlayer
              ? 2.5
              : isActivePlayer
                ? 1.5
                : 1,
          opacity: isFlashing ? 1 : isHighlighted ? (pressed ? 0.76 : 1) : 0.42,
        },
      ]}
      testID={isBlinking ? `box-${box}-pending` : `box-${box}`}
    >
      <Animated.Text
        style={[
          styles.score,
          {
            color: isFlashing
              ? colors.destructiveForeground
              : isHighlighted
                ? colors.foreground
                : colors.mutedForeground,
            opacity: blinkOpacity,
          },
        ]}
        testID={isBlinking ? 'pending-seed-count' : undefined}
      >
        {score}
      </Animated.Text>
      {isOwnedByAnotherPlayer ? (
        <View
          style={[
            styles.ownerDot,
            { backgroundColor: getPlayerColor(owner, colors) },
          ]}
        />
      ) : null}
    </Pressable>
  );
}

type PlayerNameProps = {
  player: PlayerId;
  name: string;
  activePlayer: PlayerId;
};

function PlayerName({ player, name, activePlayer }: PlayerNameProps) {
  const colors = useColors();

  return (
    <Text
      style={[
        styles.boardPlayerName,
        player === 'A' ? styles.topPlayerName : styles.sidePlayerName,
        {
          color: getPlayerColor(player, colors),
          opacity: player === activePlayer ? 1 : 0.42,
        },
      ]}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.72}
    >
      {name}
    </Text>
  );
}

type WarehouseBoxProps = {
  player: PlayerId;
  name: string;
  score: number;
  activePlayer: PlayerId;
};

function WarehouseBox({
  player,
  name,
  score,
  activePlayer,
}: WarehouseBoxProps) {
  const colors = useColors();
  const isActive = player === activePlayer;

  return (
    <View
      accessibilityLabel={`مستودع ${name}: ${score} حبات`}
      style={[
        styles.warehouseBox,
        {
          backgroundColor: colors.card,
          borderColor: isActive ? colors.primary : colors.tileBorder,
          borderWidth: isActive ? 1.5 : 1,
        },
      ]}
      testID={`warehouse-${player}`}
    >
      <Text
        style={[
          styles.warehousePlayer,
          { color: getPlayerColor(player, colors) },
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.68}
      >
        {name}
      </Text>
      <Text style={[styles.warehouseScore, { color: colors.foreground }]}>
        {score}
      </Text>
    </View>
  );
}

function triggerHaptic() {
  if (Platform.OS !== 'web') {
    void Haptics.selectionAsync();
  }
}

function getPlayerForBox(box: BoxId): PlayerId {
  return box[0] as PlayerId;
}

function isBoardEmpty(board: Board): boolean {
  return BOX_ORDER.every((box) => board[box] === 0);
}

export default function GameScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [board, setBoard] = useState<Board>(() => createInitialBoard());
  const [warehouses, setWarehouses] = useState<Warehouses>(() =>
    createEmptyWarehouses(),
  );
  const [activePlayer, setActivePlayer] = useState<PlayerId>('A');
  const [roundNumber, setRoundNumber] = useState(1);
  const [pendingBox, setPendingBox] = useState<BoxId | null>(null);
  const [flashBox, setFlashBox] = useState<BoxId | null>(null);
  const [isAnimating, setIsAnimating] = useState(false);
  const [phase, setPhase] = useState<GamePhase>('round1');
  const [hasStarted, setHasStarted] = useState(false);
  const [playerNames, setPlayerNames] = useState<PlayerNames>({
    A: '',
    B: '',
    C: '',
  });
  const [boxOwners, setBoxOwners] = useState<BoxOwners>(() =>
    createInitialBoxOwners(),
  );
  const [boxLossHistory, setBoxLossHistory] = useState<BoxLossHistory>(() =>
    createEmptyBoxLossHistory(),
  );
  const [purchasedBoxes, setPurchasedBoxes] = useState<BoxId[]>([]);
  const [auctionBoxes, setAuctionBoxes] = useState<BoxId[]>([]);
  const [auctionForcedBuyers, setAuctionForcedBuyers] = useState<
    Partial<Record<BoxId, PlayerId>>
  >({});
  const [purchaseTarget, setPurchaseTarget] = useState<BoxId | null>(null);
  const [purchaseBuyer, setPurchaseBuyer] = useState<PlayerId | null>(null);
  const [purchaseAmount, setPurchaseAmount] = useState('');
  const [playersWithoutBoxesAtRoundStart, setPlayersWithoutBoxesAtRoundStart] =
    useState<PlayerId[]>([]);
  const [winner, setWinner] = useState<PlayerId | null>(null);
  const [gameNotice, setGameNotice] = useState<string | null>(null);
  const [isResetOpen, setIsResetOpen] = useState(false);
  const isAnimatingRef = useRef(false);
  const animationTokenRef = useRef(0);
  const animationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canStart = WAREHOUSE_ORDER.every(
    (player) => playerNames[player].trim().length > 0,
  );

  function startGame() {
    if (!canStart) return;
    setPlayerNames((current) => ({
      A: current.A.trim(),
      B: current.B.trim(),
      C: current.C.trim(),
    }));
    setHasStarted(true);
  }

  useEffect(
    () => () => {
      animationTokenRef.current += 1;
      if (animationTimerRef.current) {
        clearTimeout(animationTimerRef.current);
      }
    },
    [],
  );

  function finishRound(
    finalBoard: Board,
    finalWarehouses: Warehouses,
    eliminatedPlayers = playersWithoutBoxesAtRoundStart,
  ) {
    setPendingBox(null);
    setFlashBox(null);
    setBoard(finalBoard);
    const roundWinner = isBoardEmpty(finalBoard)
      ? findWinner(finalWarehouses)
      : null;

    if (roundWinner) {
      setWarehouses(finalWarehouses);
      setWinner(roundWinner);
      setPhase('winner');
      setGameNotice(null);
      return;
    }

    setWarehouses(addEliminationBeads(finalWarehouses, eliminatedPlayers));
    setPhase('round-finished');
    setGameNotice(null);
  }

  function finishTurn(
    player: PlayerId,
    finalBoard: Board,
    finalWarehouses: Warehouses,
    result: 'captured' | 'pending' | 'invalid',
    nextPendingBox: BoxId | null,
  ) {
    setFlashBox(null);
    if (result !== 'captured') {
      setPendingBox(result === 'pending' ? nextPendingBox : null);
      setGameNotice(result === 'invalid' ? 'تعذر إكمال التوزيع.' : null);
      isAnimatingRef.current = false;
      setIsAnimating(false);
      return;
    }

    setPendingBox(null);
    if (isBoardEmpty(finalBoard)) {
      finishRound(finalBoard, finalWarehouses);
      isAnimatingRef.current = false;
      setIsAnimating(false);
      return;
    }

    const nextPlayer = nextPlayerWithSeeds(finalBoard, player, boxOwners);
    if (!nextPlayer) {
      if (isBoardEmpty(finalBoard)) {
        finishRound(finalBoard, finalWarehouses);
      } else {
        setGameNotice('لا توجد خانة قابلة للعب رغم بقاء حبات في الساحة.');
      }
    } else {
      setActivePlayer(nextPlayer);
      setGameNotice(null);
    }
    isAnimatingRef.current = false;
    setIsAnimating(false);
  }

  function applyAction(action: MoveAction, player: PlayerId) {
    setFlashBox(
      action.seeds > 0 || (action.warehouseSeeds ?? 0) > 0 ? action.box : null,
    );
    setBoard((current) => ({
      ...current,
      [action.box]: current[action.box] + action.seeds,
    }));

    const storedSeeds = action.warehouseSeeds ?? 0;
    if (storedSeeds > 0) {
      const warehousePlayer = action.warehousePlayer ?? player;
      setWarehouses((current) => ({
        ...current,
        [warehousePlayer]: current[warehousePlayer] + storedSeeds,
      }));
    }
  }

  function getFillableBoxesForPlayer(player: PlayerId): BoxId[] {
    const homeBoxes = PLAYER_BOXES[player];
    const currentEmptyBoxes = homeBoxes.filter(
      (box) =>
        boxOwners[box] === player &&
        board[box] === 0 &&
        !purchasedBoxes.includes(box),
    );
    const filledHomeBoxes = homeBoxes.filter(
      (box) => boxOwners[box] === player && board[box] > 0,
    ).length;
    const remainingHomeSlots = Math.max(
      0,
      homeBoxes.length - filledHomeBoxes - currentEmptyBoxes.length,
    );
    const oldestLostBoxes = boxLossHistory[player].filter(
      (box) =>
        homeBoxes.includes(box) &&
        boxOwners[box] !== player &&
        board[box] === 0,
    );
    const reclaimLimit = playersWithoutBoxesAtRoundStart.includes(player)
      ? filledHomeBoxes > 0
        ? 0
        : 1
      : remainingHomeSlots;
    return [
      ...currentEmptyBoxes,
      ...oldestLostBoxes.slice(0, Math.min(remainingHomeSlots, reclaimLimit)),
    ];
  }

  function handleBoxPress(box: BoxId) {
    if (isAnimatingRef.current) return;

    if (phase === 'round-setup') {
      const player = WAREHOUSE_ORDER.find((candidate) =>
        getFillableBoxesForPlayer(candidate).includes(box),
      );
      if (!player || board[box] !== 0 || warehouses[player] < 10) return;
      const previousOwner = boxOwners[box];

      triggerHaptic();
      setBoard((current) => ({ ...current, [box]: 10 }));
      setWarehouses((current) => ({
        ...current,
        [player]: current[player] - 10,
      }));
      setBoxOwners((current) => ({ ...current, [box]: player }));
      setPurchasedBoxes((current) =>
        current.filter((purchased) => purchased !== box),
      );
      setBoxLossHistory((current) => {
        const updated = {
          A: current.A.filter((lostBox) => lostBox !== box),
          B: current.B.filter((lostBox) => lostBox !== box),
          C: current.C.filter((lostBox) => lostBox !== box),
        };
        if (
          previousOwner !== player &&
          PLAYER_BOXES[previousOwner].includes(box) &&
          !updated[previousOwner].includes(box)
        ) {
          updated[previousOwner] = [...updated[previousOwner], box];
        }
        return updated;
      });
      return;
    }

    if (phase === 'round-auction') {
      if (!auctionBoxes.includes(box)) return;
      triggerHaptic();
      setPurchaseTarget(box);
      setPurchaseBuyer(auctionForcedBuyers[box] ?? null);
      setPurchaseAmount('');
      return;
    }

    if (phase !== 'round1' && phase !== 'round-play') return;

    const isAllowedSelection =
      pendingBox !== null
        ? pendingBox === box
        : boxOwners[box] === activePlayer;
    if (
      !isAllowedSelection ||
      board[box] === 0 ||
      (pendingBox !== null && pendingBox !== box)
    ) {
      return;
    }

    triggerHaptic();
    setGameNotice(null);
    const simulation =
      phase === 'round1'
        ? simulateMove(board, warehouses, box, activePlayer)
        : simulateRoundTwoMove(
            board,
            warehouses,
            box,
            activePlayer,
            boxOwners,
            purchasedBoxes,
          );
    if (simulation.result === 'invalid' && simulation.actions.length === 0) {
      return;
    }

    setPendingBox(null);
    setFlashBox(null);
    const token = animationTokenRef.current + 1;
    animationTokenRef.current = token;
    isAnimatingRef.current = true;
    setIsAnimating(true);

    let actionIndex = 0;
    const stepDelay =
      simulation.actions.length > 30
        ? FAST_ANIMATION_STEP_MS
        : ANIMATION_STEP_MS;

    function animateNextAction() {
      if (token !== animationTokenRef.current) return;

      if (actionIndex >= simulation.actions.length) {
        setBoard(simulation.board);
        setWarehouses(simulation.warehouses);
        finishTurn(
          activePlayer,
          simulation.board,
          simulation.warehouses,
          simulation.result,
          simulation.pendingBox,
        );
        animationTimerRef.current = null;
        return;
      }

      const action = simulation.actions[actionIndex];
      actionIndex += 1;
      applyAction(action, activePlayer);
      animationTimerRef.current = setTimeout(animateNextAction, stepDelay);
    }

    animateNextAction();
  }

  function beginNextRound() {
    const nextRound = roundNumber + 1;
    const alreadyEliminated = WAREHOUSE_ORDER.filter(
      (player) => !BOX_ORDER.some((box) => boxOwners[box] === player),
    );
    setRoundNumber(nextRound);
    setBoard(createEmptyBoard());
    setActivePlayer(getRoundStarter(nextRound));
    setPlayersWithoutBoxesAtRoundStart(alreadyEliminated);
    setAuctionBoxes([]);
    setAuctionForcedBuyers({});
    setPendingBox(null);
    setGameNotice(null);
    setPhase('round-setup');
    triggerHaptic();
  }

  function beginRoundPlay(
    roundBoard = board,
    roundOwners = boxOwners,
    roundWarehouses = warehouses,
  ) {
    const eliminatedPlayers = playersWithoutBoxesAtRoundStart.filter(
      (player) => !BOX_ORDER.some((box) => roundOwners[box] === player),
    );
    setPlayersWithoutBoxesAtRoundStart(eliminatedPlayers);
    const starter = getRoundStarter(roundNumber);
    const firstPlayer = firstPlayerWithSeeds(roundBoard, starter, roundOwners);
    setActivePlayer(firstPlayer ?? starter);
    if (isBoardEmpty(roundBoard)) {
      finishRound(roundBoard, roundWarehouses, eliminatedPlayers);
      return;
    }
    setPhase('round-play');
  }

  function beginRoundAuction() {
    const emptyBoxes = BOX_ORDER.filter(
      (box) =>
        board[box] === 0 &&
        boxOwners[box] === getPlayerForBox(box) &&
        !purchasedBoxes.includes(box),
    );
    setAuctionBoxes(emptyBoxes);
    setAuctionForcedBuyers({});
    setGameNotice(null);
    if (emptyBoxes.length > 0) {
      setPhase('round-auction');
    } else {
      beginRoundPlay();
    }
    triggerHaptic();
  }

  function cancelPurchase() {
    setPurchaseTarget(null);
    setPurchaseBuyer(null);
    setPurchaseAmount('');
  }

  function completePurchase() {
    if (!purchaseTarget || !purchaseBuyer) return;
    const amount = Number(purchaseAmount);
    if (!Number.isSafeInteger(amount) || amount < 0) return;

    const originalOwner = getPlayerForBox(purchaseTarget);
    const seller = WAREHOUSE_ORDER.find(
      (player) => player !== originalOwner && player !== purchaseBuyer,
    );
    if (!seller) return;

    const updatedWarehouses = {
      ...warehouses,
      [purchaseBuyer]: warehouses[purchaseBuyer] - amount,
      [seller]: warehouses[seller] + amount,
    };
    const updatedOwners = {
      ...boxOwners,
      [purchaseTarget]: purchaseBuyer,
    };
    const wasForced = auctionForcedBuyers[purchaseTarget] !== undefined;
    const siblingBox = !wasForced
      ? auctionBoxes.find(
          (box) =>
            box !== purchaseTarget &&
            getPlayerForBox(box) === originalOwner &&
            auctionForcedBuyers[box] === undefined,
        )
      : undefined;
    const forcedSiblingBuyer = siblingBox
      ? WAREHOUSE_ORDER.find(
          (player) => player !== originalOwner && player !== purchaseBuyer,
        )
      : undefined;
    const nextLossHistory = {
      ...boxLossHistory,
      [originalOwner]: boxLossHistory[originalOwner].includes(purchaseTarget)
        ? boxLossHistory[originalOwner]
        : [...boxLossHistory[originalOwner], purchaseTarget],
    };

    setWarehouses(updatedWarehouses);
    setBoxOwners(updatedOwners);
    setBoxLossHistory(nextLossHistory);
    setPurchasedBoxes((current) =>
      current.includes(purchaseTarget) ? current : [...current, purchaseTarget],
    );
    const remainingAuctionBoxes = auctionBoxes.filter(
      (box) => box !== purchaseTarget,
    );
    setAuctionBoxes(remainingAuctionBoxes);
    setAuctionForcedBuyers((current) => {
      const updated = { ...current };
      delete updated[purchaseTarget];
      if (siblingBox && forcedSiblingBuyer) {
        updated[siblingBox] = forcedSiblingBuyer;
      }
      return updated;
    });
    setPurchaseTarget(null);
    setPurchaseBuyer(null);
    setPurchaseAmount('');

    if (remainingAuctionBoxes.length === 0) {
      beginRoundPlay(board, updatedOwners, updatedWarehouses);
    }
    triggerHaptic();
  }

  function resetGame() {
    animationTokenRef.current += 1;
    if (animationTimerRef.current) {
      clearTimeout(animationTimerRef.current);
      animationTimerRef.current = null;
    }
    isAnimatingRef.current = false;
    setBoard(createInitialBoard());
    setWarehouses(createEmptyWarehouses());
    setActivePlayer('A');
    setRoundNumber(1);
    setPendingBox(null);
    setFlashBox(null);
    setPhase('round1');
    setBoxOwners(createInitialBoxOwners());
    setBoxLossHistory(createEmptyBoxLossHistory());
    setPurchasedBoxes([]);
    setAuctionBoxes([]);
    setAuctionForcedBuyers({});
    setPurchaseTarget(null);
    setPurchaseBuyer(null);
    setPurchaseAmount('');
    setIsAnimating(false);
    setPlayersWithoutBoxesAtRoundStart([]);
    setWinner(null);
    setGameNotice(null);
    setIsResetOpen(false);
    triggerHaptic();
  }

  function renderScoreBox(box: BoxId) {
    const isSetupSelectable =
      phase === 'round-setup' &&
      WAREHOUSE_ORDER.some(
        (player) =>
          warehouses[player] >= 10 &&
          getFillableBoxesForPlayer(player).includes(box),
      );
    const isAuctionSelectable =
      phase === 'round-auction' && auctionBoxes.includes(box);
    const canInteract =
      phase === 'round1' || phase === 'round-play'
        ? pendingBox !== null
          ? pendingBox === box
          : boxOwners[box] === activePlayer && board[box] > 0
        : isSetupSelectable || isAuctionSelectable;

    return (
      <ScoreBox
        key={box}
        box={box}
        score={board[box]}
        player={getPlayerForBox(box)}
        owner={boxOwners[box]}
        ownerName={playerNames[boxOwners[box]] || boxOwners[box]}
        activePlayer={activePlayer}
        pendingBox={pendingBox}
        flashBox={flashBox}
        canInteract={canInteract}
        isSetupSelectable={isSetupSelectable}
        isAuctionSelectable={isAuctionSelectable}
        isAnimating={isAnimating}
        onPress={handleBoxPress}
      />
    );
  }

  const needsMoreSetupFill =
    phase === 'round-setup' &&
    WAREHOUSE_ORDER.some(
      (player) =>
        warehouses[player] >= 10 &&
        getFillableBoxesForPlayer(player).length > 0,
    );

  if (!hasStarted) {
    return (
      <View
        style={[
          styles.screen,
          {
            backgroundColor: colors.background,
            paddingTop: insets.top + (isBrowserPreview ? 67 : 12),
            paddingBottom: insets.bottom + (isBrowserPreview ? 34 : 12),
          },
        ]}
      >
        <KeyboardAwareScrollViewCompat
          contentContainerStyle={styles.nameSetupContent}
          style={styles.nameSetupScroll}
          showsVerticalScrollIndicator={false}
          testID="player-name-setup"
        >
          <Text style={[styles.title, { color: colors.foreground }]}>
            المبايعة
          </Text>
          <Text
            style={[
              styles.nameSetupSubtitle,
              { color: colors.mutedForeground },
            ]}
          >
            أدخل أسماء اللاعبين قبل بدء اللعب
          </Text>
          {WAREHOUSE_ORDER.map((player) => (
            <View key={player} style={styles.nameField}>
              <Text
                style={[
                  styles.nameLabel,
                  { color: getPlayerColor(player, colors) },
                ]}
              >
                اللاعب {player}
              </Text>
              <TextInput
                accessibilityLabel={`اسم اللاعب ${player}`}
                autoCapitalize="words"
                maxLength={24}
                onChangeText={(value) =>
                  setPlayerNames((current) => ({
                    ...current,
                    [player]: value,
                  }))
                }
                placeholder="اكتب الاسم"
                placeholderTextColor={colors.mutedForeground}
                returnKeyType={player === 'C' ? 'done' : 'next'}
                style={[
                  styles.nameInput,
                  {
                    backgroundColor: colors.tile,
                    borderColor: colors.tileBorder,
                    color: colors.foreground,
                  },
                ]}
                testID={`player-name-${player}`}
                value={playerNames[player]}
              />
            </View>
          ))}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !canStart }}
            disabled={!canStart}
            onPress={startGame}
            style={({ pressed }) => [
              styles.phaseButton,
              styles.startGameButton,
              {
                backgroundColor: colors.primary,
                opacity: !canStart ? 0.42 : pressed ? 0.74 : 1,
              },
            ]}
            testID="start-game"
          >
            <Text
              style={[
                styles.phaseButtonText,
                { color: colors.primaryForeground },
              ]}
            >
              ابدأ اللعبة
            </Text>
          </Pressable>
        </KeyboardAwareScrollViewCompat>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.screen,
        {
          backgroundColor: colors.background,
          paddingTop: insets.top + (isBrowserPreview ? 67 : 12),
          paddingBottom: insets.bottom + (isBrowserPreview ? 34 : 12),
        },
      ]}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        testID="game-screen"
      >
        <View style={styles.topLine}>
          <Text style={[styles.title, { color: colors.foreground }]}>
            المبايعة
          </Text>
        </View>

        <View style={styles.board}>
          <View style={styles.topPlayer}>
            <PlayerName
              player="A"
              name={playerNames.A}
              activePlayer={activePlayer}
            />
            <View style={styles.topBoxes}>{TOP_BOXES.map(renderScoreBox)}</View>
          </View>

          <View style={styles.sidePlayers}>
            <View style={styles.sidePlayer}>
              <PlayerName
                player="B"
                name={playerNames.B}
                activePlayer={activePlayer}
              />
              <View style={styles.verticalBoxes}>
                {PLAYER_BOXES.B.map(renderScoreBox)}
              </View>
            </View>

            <View style={styles.sidePlayer}>
              <View style={styles.verticalBoxes}>
                {PLAYER_BOXES.C.map(renderScoreBox)}
              </View>
              <PlayerName
                player="C"
                name={playerNames.C}
                activePlayer={activePlayer}
              />
            </View>
          </View>
        </View>

        {phase === 'round-finished' ? (
          <View style={styles.phaseMessage}>
            <Text
              style={[
                styles.gameNotice,
                { color: colors.primary, textAlign: 'center' },
              ]}
              testID="round-finished"
            >
              انتهت الجولة {roundNumber}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={beginNextRound}
              style={({ pressed }) => [
                styles.phaseButton,
                {
                  backgroundColor: colors.primary,
                  opacity: pressed ? 0.74 : 1,
                },
              ]}
              testID="begin-round-two"
            >
              <Text
                style={[
                  styles.phaseButtonText,
                  { color: colors.primaryForeground },
                ]}
              >
                بدء تجهيز الجولة {roundNumber + 1}
              </Text>
            </Pressable>
          </View>
        ) : phase === 'round-setup' ? (
          <View style={styles.phaseMessage}>
            <Text
              style={[
                styles.gameNotice,
                { color: colors.mutedForeground, textAlign: 'center' },
              ]}
            >
              الجولة {roundNumber}: اختر الخانات التي تريد ملأها؛ كل خانة تحتاج
              10 حبات. املأ كل ما تسمح به حبات مستودعك.
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: needsMoreSetupFill }}
              disabled={needsMoreSetupFill}
              onPress={beginRoundAuction}
              style={({ pressed }) => [
                styles.phaseButton,
                {
                  backgroundColor: colors.primary,
                  opacity: needsMoreSetupFill ? 0.45 : pressed ? 0.74 : 1,
                },
              ]}
              testID="continue-to-auction"
            >
              <Text
                style={[
                  styles.phaseButtonText,
                  { color: colors.primaryForeground },
                ]}
              >
                متابعة إلى المبايعة
              </Text>
            </Pressable>
          </View>
        ) : phase === 'round-auction' ? (
          <Text
            style={[
              styles.gameNotice,
              { color: colors.primary, textAlign: 'center' },
            ]}
            testID="round-auction"
          >
            اضغط على كل خانة فارغة لإتمام المبايعة
          </Text>
        ) : phase === 'round-play' ? (
          <Text
            style={[
              styles.gameNotice,
              { color: colors.primary, textAlign: 'center' },
            ]}
            testID="round-turn"
          >
            الجولة {roundNumber} · دور {playerNames[activePlayer]}
          </Text>
        ) : phase === 'winner' && winner ? (
          <View
            style={[
              styles.winnerPanel,
              { backgroundColor: colors.card, borderColor: colors.primary },
            ]}
            testID="game-winner"
          >
            <Feather name="award" size={36} color={colors.primary} />
            <Text style={[styles.winnerTitle, { color: colors.primary }]}>
              انتهت اللعبة
            </Text>
            <Text style={[styles.winnerName, { color: colors.foreground }]}>
              {playerNames[winner]}
            </Text>
            <Text
              style={[
                styles.gameNotice,
                { color: colors.mutedForeground, marginTop: 0 },
              ]}
            >
              هو الفائز
            </Text>
          </View>
        ) : gameNotice ? (
          <Text
            style={[styles.gameNotice, { color: colors.mutedForeground }]}
            accessibilityRole="alert"
            testID="game-notice"
          >
            {gameNotice}
          </Text>
        ) : null}

        <View style={styles.warehouses}>
          {WAREHOUSE_ORDER.map((player) => (
            <WarehouseBox
              key={player}
              player={player}
              name={playerNames[player]}
              score={warehouses[player]}
              activePlayer={activePlayer}
            />
          ))}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="إعادة بدء اللعب"
          onPress={() => setIsResetOpen(true)}
          style={({ pressed }) => [
            styles.resetButton,
            {
              backgroundColor: colors.card,
              borderColor: colors.primary,
              opacity: pressed ? 0.72 : 1,
              marginTop: 12,
            },
          ]}
          testID="restart-game"
        >
          <Feather name="rotate-ccw" size={32} color={colors.primary} />
        </Pressable>
      </ScrollView>

      <Modal
        animationType="fade"
        transparent
        visible={purchaseTarget !== null}
        onRequestClose={cancelPurchase}
      >
        <View
          style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}
        >
          <View
            style={[
              styles.confirmCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.confirmTitle, { color: colors.foreground }]}>
              مبايعة خانة فارغة
            </Text>
            {purchaseTarget && !purchaseBuyer ? (
              <>
                <Text
                  style={[
                    styles.confirmDescription,
                    { color: colors.mutedForeground },
                  ]}
                >
                  {`خانة ${
                    playerNames[getPlayerForBox(purchaseTarget)]
                  } أصبحت فارغة. من يشتريها؟`}
                </Text>
                <View style={styles.confirmActions}>
                  {WAREHOUSE_ORDER.filter(
                    (player) => player !== getPlayerForBox(purchaseTarget),
                  ).map((player) => (
                    <Pressable
                      key={player}
                      accessibilityRole="button"
                      onPress={() => setPurchaseBuyer(player)}
                      style={({ pressed }) => [
                        styles.confirmButton,
                        {
                          backgroundColor: colors.secondary,
                          opacity: pressed ? 0.72 : 1,
                        },
                      ]}
                      testID={`choose-buyer-${player}`}
                    >
                      <Text
                        style={[
                          styles.phaseButtonText,
                          { color: getPlayerColor(player, colors) },
                        ]}
                      >
                        {playerNames[player]}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : purchaseBuyer && purchaseTarget ? (
              <>
                <Text
                  style={[
                    styles.confirmDescription,
                    { color: colors.mutedForeground },
                  ]}
                >
                  {`يدفع ${playerNames[purchaseBuyer]} إلى ${
                    playerNames[
                      WAREHOUSE_ORDER.find(
                        (player) =>
                          player !== getPlayerForBox(purchaseTarget) &&
                          player !== purchaseBuyer,
                      ) ?? purchaseBuyer
                    ]
                  }`}
                </Text>
                <Text
                  style={[
                    styles.confirmDescription,
                    { color: colors.mutedForeground },
                  ]}
                >
                  بعد إتمام المبايعة تصبح الخانة ملكًا للمشتري، وتذهب الحبات التي
                  تصل إليها إلى مستودعه.
                </Text>
                <TextInput
                  accessibilityLabel="ثمن شراء الخانة"
                  keyboardType="number-pad"
                  maxLength={12}
                  onChangeText={(value) =>
                    setPurchaseAmount(normalizePurchaseAmount(value))
                  }
                  placeholder="عدد الحبات"
                  placeholderTextColor={colors.mutedForeground}
                  selectionColor={colors.primary}
                  style={[
                    styles.purchaseInput,
                    {
                      backgroundColor: colors.tile,
                      borderColor: colors.tileBorder,
                      color: colors.foreground,
                    },
                  ]}
                  testID="purchase-amount"
                  value={purchaseAmount}
                />
                <View style={styles.confirmActions}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={purchaseAmount.length === 0}
                    onPress={completePurchase}
                    style={({ pressed }) => [
                      styles.confirmButton,
                      {
                        backgroundColor: colors.primary,
                        opacity:
                          purchaseAmount.length === 0
                            ? 0.45
                            : pressed
                              ? 0.72
                              : 1,
                      },
                    ]}
                    testID="confirm-purchase"
                  >
                    <Text
                      style={[
                        styles.phaseButtonText,
                        { color: colors.primaryForeground },
                      ]}
                    >
                      إتمام المبايعة
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setPurchaseBuyer(null);
                      setPurchaseAmount('');
                    }}
                    style={({ pressed }) => [
                      styles.cancelButton,
                      {
                        backgroundColor: colors.secondary,
                        opacity: pressed ? 0.72 : 1,
                      },
                    ]}
                    testID="back-to-buyers"
                  >
                    <Text
                      style={[
                        styles.cancelText,
                        { color: colors.secondaryForeground },
                      ]}
                    >
                      رجوع
                    </Text>
                  </Pressable>
                </View>
              </>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={cancelPurchase}
              style={({ pressed }) => [
                styles.cancelButton,
                styles.purchaseCancel,
                {
                  backgroundColor: colors.secondary,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
              testID="cancel-purchase"
            >
              <Text
                style={[
                  styles.cancelText,
                  { color: colors.secondaryForeground },
                ]}
              >
                إلغاء
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal
        animationType="fade"
        transparent
        visible={isResetOpen}
        onRequestClose={() => setIsResetOpen(false)}
      >
        <View
          style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}
        >
          <View
            style={[
              styles.confirmCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View
              style={[styles.confirmIcon, { backgroundColor: colors.accent }]}
            >
              <Feather name="rotate-ccw" size={21} color={colors.primary} />
            </View>
            <Text style={[styles.confirmTitle, { color: colors.foreground }]}>
              إعادة بدء اللعب؟
            </Text>
            <Text
              style={[
                styles.confirmDescription,
                { color: colors.mutedForeground },
              ]}
            >
              ستعود الخانات إلى 10 والمستودعات إلى 0.
            </Text>
            <View style={styles.confirmActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setIsResetOpen(false)}
                style={({ pressed }) => [
                  styles.cancelButton,
                  {
                    backgroundColor: colors.secondary,
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}
                testID="cancel-restart"
              >
                <Text
                  style={[
                    styles.cancelText,
                    { color: colors.secondaryForeground },
                  ]}
                >
                  إلغاء
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={resetGame}
                style={({ pressed }) => [
                  styles.confirmButton,
                  {
                    backgroundColor: colors.primary,
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}
                testID="confirm-restart"
              >
                <Text
                  style={[
                    styles.confirmButtonText,
                    { color: colors.primaryForeground },
                  ]}
                >
                  إعادة اللعب
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 520,
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
  topLine: {
    minHeight: 64,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 36,
    fontWeight: '700',
    lineHeight: 50,
    textAlign: 'center',
  },
  board: {
    flex: 1,
    minHeight: 360,
    justifyContent: 'space-between',
    paddingTop: 8,
    paddingBottom: 20,
  },
  topPlayer: {
    alignItems: 'center',
    gap: 4,
  },
  topBoxes: {
    flexDirection: 'row',
    gap: 9,
  },
  boardPlayerName: {
    fontFamily: 'Amiri_700Bold',
    fontWeight: '700',
    textAlign: 'center',
  },
  topPlayerName: {
    maxWidth: 230,
    fontSize: 24,
    lineHeight: 34,
  },
  sidePlayerName: {
    maxWidth: 78,
    fontSize: 18,
    lineHeight: 25,
  },
  sidePlayers: {
    flex: 1,
    minHeight: 238,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 20,
  },
  sidePlayer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  verticalBoxes: {
    flexDirection: 'column',
    gap: 8,
  },
  scoreBox: {
    width: 65,
    height: 65,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ownerDot: {
    position: 'absolute',
    width: 8,
    height: 8,
    right: 7,
    bottom: 7,
    borderRadius: 4,
  },
  score: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 28,
    fontWeight: '700',
    lineHeight: 38,
    fontVariant: ['tabular-nums'],
  },
  gameNotice: {
    fontFamily: 'Amiri_400Regular',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginTop: 2,
    marginBottom: 2,
  },
  phaseMessage: {
    alignItems: 'center',
    gap: 8,
  },
  winnerPanel: {
    alignItems: 'center',
    alignSelf: 'center',
    width: '100%',
    maxWidth: 380,
    paddingHorizontal: 24,
    paddingVertical: 18,
    borderWidth: 1.5,
    borderRadius: 20,
    gap: 4,
  },
  winnerTitle: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 22,
    fontWeight: '700',
    lineHeight: 30,
  },
  winnerName: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 30,
    fontWeight: '700',
    lineHeight: 40,
    textAlign: 'center',
  },
  phaseButton: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  phaseButtonText: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  nameSetupContent: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 24,
    gap: 16,
  },
  nameSetupScroll: {
    flex: 1,
  },
  nameSetupSubtitle: {
    fontFamily: 'Amiri_400Regular',
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
  },
  nameField: {
    gap: 6,
  },
  nameLabel: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'right',
  },
  nameInput: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 14,
    fontFamily: 'Amiri_400Regular',
    fontSize: 18,
    textAlign: 'right',
  },
  startGameButton: {
    minHeight: 50,
    marginTop: 4,
  },
  warehouses: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  warehouseBox: {
    flex: 1,
    minHeight: 68,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  warehousePlayer: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 22,
  },
  warehouseScore: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 21,
    fontWeight: '700',
    lineHeight: 26,
  },
  resetButton: {
    width: 82,
    height: 82,
    borderWidth: 1,
    borderRadius: 16,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 360,
    borderWidth: 1,
    borderRadius: 24,
    padding: 22,
    alignItems: 'center',
  },
  confirmIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 13,
  },
  confirmTitle: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 22,
    fontWeight: '700',
    lineHeight: 30,
  },
  confirmDescription: {
    fontFamily: 'Amiri_400Regular',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginTop: 8,
  },
  confirmActions: {
    width: '100%',
    flexDirection: 'row-reverse',
    gap: 10,
    marginTop: 21,
  },
  purchaseInput: {
    width: '100%',
    minHeight: 52,
    borderWidth: 1,
    borderRadius: 13,
    marginTop: 16,
    paddingHorizontal: 14,
    fontFamily: 'Amiri_700Bold',
    fontSize: 22,
    textAlign: 'center',
  },
  purchaseCancel: {
    width: '100%',
    marginTop: 12,
  },
  cancelButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 17,
    fontWeight: '600',
  },
  confirmButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmButtonText: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 17,
    fontWeight: '700',
  },
});
