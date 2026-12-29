import AsyncStorage from '@react-native-async-storage/async-storage';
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
  completeFreeSplit as createFreeSplitState,
  completePaidPurchase as createPaidPurchaseState,
  computeAuctionItems,
  createEmptyBoard,
  createEmptyBoxLossHistory,
  createEmptyWarehouses,
  createInitialBoard,
  createInitialBoxOwners,
  findWinner,
  firstPlayerWithSeeds,
  getFillableBoxesForPlayer,
  getRoundStarter,
  nextPlayerWithSeeds,
  reclaimBoxDuringSetup,
  simulateFullTurn,
  simulateMove,
  simulateRoundTwoMove,
} from '@/gameEngine';
import type {
  AuctionItem,
  Board,
  BoxId,
  BoxLossHistory,
  BoxOwners,
  MoveAction,
  PlayerId,
  Warehouses,
} from '@/gameEngine';
import { useColors } from '@/hooks/useColors';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import {
  playCaptureSound,
  playDropSound,
  playFinalDropSound,
  playPurchasedDepositSound,
  playWinSound,
} from '@/utils/soundEffects';

// The browser preview has no system bars, so it simulates them. The APK has real ones.
const isBrowserPreview =
  Platform.OS === 'web' && !Capacitor.isNativePlatform();
const TOP_BOXES: readonly BoxId[] = ['A3', 'A2', 'A1'];
const WAREHOUSE_ORDER: readonly PlayerId[] = ['A', 'B', 'C'];
const ANIMATION_STEP_MS = 280;
const FAST_ANIMATION_STEP_MS = 170;
const FINAL_DROP_HOLD_MS = 520;
const CAPTURE_BANNER_MS = 3000;
const TURN_BANNER_MS = 1500;
const STORAGE_KEY = 'al-mubayaa:game-state:v2';

type GamePhase =
  | 'round1'
  | 'round-finished'
  | 'round-setup'
  | 'round-auction'
  | 'round-play'
  | 'winner';
type PlayerNames = Record<PlayerId, string>;
type FlashTone = 'red' | 'blue';
type FlashState = { box: BoxId; tone: FlashTone } | null;

type CenterBanner =
  | {
      kind: 'capture';
      player: PlayerId;
      playerName: string;
      counts: number[];
      total: number;
      nextTurnPlayer: PlayerId | null;
    }
  | {
      kind: 'turn';
      player: PlayerId;
      playerName: string;
    };

type SavedGameState = {
  hasStarted: boolean;
  playerNames: PlayerNames;
  board: Board;
  warehouses: Warehouses;
  activePlayer: PlayerId;
  roundNumber: number;
  pendingBox: BoxId | null;
  phase: GamePhase;
  boxOwners: BoxOwners;
  boxLossHistory: BoxLossHistory;
  purchasedBoxes: BoxId[];
  auctionItems: AuctionItem[];
  playersWithoutBoxesAtRoundStart: PlayerId[];
  winner: PlayerId | null;
  isMuted: boolean;
};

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
  selectedForPlay: boolean;
  flashTone: FlashTone | null;
  canInteract: boolean;
  isSetupSelectable: boolean;
  isAuctionSelectable: boolean;
  isAnimating: boolean;
  onPress: (box: BoxId) => void;
  onPreviewPress: (box: BoxId) => void;
  onPlayPress: (box: BoxId) => void;
};

function ScoreBox({
  box,
  score,
  player,
  owner,
  ownerName,
  activePlayer,
  pendingBox,
  selectedForPlay,
  flashTone,
  canInteract,
  isSetupSelectable,
  isAuctionSelectable,
  isAnimating,
  onPress,
  onPreviewPress,
  onPlayPress,
}: ScoreBoxProps) {
  const colors = useColors();
  const blinkOpacity = useRef(new Animated.Value(1)).current;
  const isActivePlayer = owner === activePlayer;
  const isBlinking = pendingBox === box;
  const isFlashingRed = flashTone === 'red';
  const isFlashingBlue = flashTone === 'blue';
  const isFlashing = isFlashingRed || isFlashingBlue;
  const isOwnedByAnotherPlayer = owner !== player;
  const isHighlighted =
    isActivePlayer ||
    isBlinking ||
    selectedForPlay ||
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

  const ownerColor = getPlayerColor(owner, colors);

  return (
    <View
      style={[
        styles.scoreBoxWrap,
        selectedForPlay ? styles.scoreBoxWrapSelected : null,
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${score} حبات، الملكية للاعب ${ownerName}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => onPress(box)}
        style={({ pressed }) => [
          styles.scoreBox,
          {
            backgroundColor: isFlashingBlue
              ? colors.flashBlue
              : isFlashingRed
                ? colors.flashRed
                : isBlinking
                  ? colors.accent
                  : isAuctionSelectable || isSetupSelectable
                    ? colors.accent
                    : colors.tile,
            borderColor: isFlashingBlue
              ? colors.flashBlue
              : isFlashingRed
                ? colors.flashRed
                : isOwnedByAnotherPlayer
                  ? ownerColor
                  : isHighlighted
                    ? colors.primary
                    : colors.tileBorder,
            borderWidth:
              isFlashing || isBlinking || isOwnedByAnotherPlayer
                ? 2.5
                : isActivePlayer
                  ? 1.5
                  : 1,
            opacity: isFlashing
              ? 1
              : isHighlighted
                ? pressed
                  ? 0.76
                  : 1
                : isOwnedByAnotherPlayer
                  ? 0.72
                  : 0.42,
          },
        ]}
        testID={isBlinking ? `box-${box}-pending` : `box-${box}`}
      >
        <Animated.Text
          style={[
            styles.score,
            isOwnedByAnotherPlayer && styles.scoreWithOwner,
            {
              color: isFlashingBlue
                ? colors.flashBlueForeground
                : isFlashingRed
                  ? colors.flashRedForeground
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
          <Text
            style={[
              styles.boxOwnerName,
              {
                color: isFlashing
                  ? isFlashingBlue
                    ? colors.flashBlueForeground
                    : colors.flashRedForeground
                  : ownerColor,
              },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.62}
            testID={`box-${box}-owner`}
          >
            {ownerName}
          </Text>
        ) : null}
      </Pressable>
      {selectedForPlay ? (
        <View style={styles.boxActionControls}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`معاينة الحصاد من خانة ${ownerName}`}
            disabled={isAnimating}
            onPress={() => onPreviewPress(box)}
            style={({ pressed }) => [
              styles.boxFlagButton,
              {
                backgroundColor: colors.secondary,
                borderColor: colors.border,
                opacity: pressed ? 0.72 : 1,
              },
            ]}
            testID={`box-${box}-preview`}
          >
            <Text style={styles.boxPlayFlag}>🚩</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`العب من خانة ${ownerName}`}
            disabled={isAnimating}
            onPress={() => onPlayPress(box)}
            style={({ pressed }) => [
              styles.boxPlayButton,
              {
                backgroundColor: colors.primary,
                borderColor: colors.card,
                opacity: pressed ? 0.72 : 1,
              },
            ]}
            testID={`box-${box}-play`}
          >
            <Text
              style={[
                styles.boxPlayText,
                { color: colors.primaryForeground },
              ]}
            >
              العب
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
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
  pulseToken: number | null;
};

function WarehouseBox({
  player,
  name,
  score,
  activePlayer,
  pulseToken,
}: WarehouseBoxProps) {
  const colors = useColors();
  const isActive = player === activePlayer;
  const playerColor = getPlayerColor(player, colors);
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const [showPlusOne, setShowPlusOne] = useState(false);

  useEffect(() => {
    if (!pulseToken) return;
    setShowPlusOne(true);
    pulseAnim.stopAnimation();
    pulseAnim.setValue(0);

    Animated.sequence([
      Animated.timing(pulseAnim, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.quad),
        useNativeDriver: false,
      }),
      Animated.delay(380),
      Animated.timing(pulseAnim, {
        toValue: 0,
        duration: 240,
        easing: Easing.in(Easing.quad),
        useNativeDriver: false,
      }),
    ]).start(({ finished }) => {
      if (finished) {
        setShowPlusOne(false);
      }
    });
  }, [pulseAnim, pulseToken]);

  const badgeTranslateY = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [6, -6],
  });

  return (
    <View
      accessibilityLabel={`مستودع ${name}: ${score} حبات`}
      style={[
        styles.warehouseBox,
        {
          backgroundColor: colors.card,
          borderColor: showPlusOne
            ? playerColor
            : isActive
              ? colors.primary
              : colors.tileBorder,
          borderWidth: showPlusOne ? 2 : isActive ? 1.5 : 1,
        },
      ]}
      testID={`warehouse-${player}`}
    >
      {showPlusOne ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.plusOneBadge,
            {
              backgroundColor: playerColor,
              opacity: pulseAnim,
              transform: [{ translateY: badgeTranslateY }],
            },
          ]}
        >
          <Text
            style={[
              styles.plusOneText,
              { color: colors.primaryForeground },
            ]}
          >
            +1
          </Text>
        </Animated.View>
      ) : null}
      <Text
        style={[styles.warehousePlayer, { color: playerColor }]}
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

function formatPreviewYield(seeds: number): string {
  if (seeds === 1) return 'حرتوشة واحدة';
  if (seeds === 2) return 'حبتان';
  if (seeds >= 3 && seeds <= 10) return `${seeds} حبات`;
  return `${seeds} حبة`;
}

export default function GameScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [hasHydrated, setHasHydrated] = useState(false);
  const [board, setBoard] = useState<Board>(() => createInitialBoard());
  const [warehouses, setWarehouses] = useState<Warehouses>(() =>
    createEmptyWarehouses(),
  );
  const [activePlayer, setActivePlayer] = useState<PlayerId>('A');
  const [roundNumber, setRoundNumber] = useState(1);
  const [pendingBox, setPendingBox] = useState<BoxId | null>(null);
  const [selectedBoxForPlay, setSelectedBoxForPlay] =
    useState<BoxId | null>(null);
  const [movePreview, setMovePreview] = useState<{
    box: BoxId;
    player: PlayerId;
    expectedSeeds: number;
    continuesTurn: boolean;
  } | null>(null);
  const [flashState, setFlashState] = useState<FlashState>(null);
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
  const [auctionItems, setAuctionItems] = useState<AuctionItem[]>([]);
  const [activeAuctionItem, setActiveAuctionItem] =
    useState<AuctionItem | null>(null);
  const [purchaseBuyer, setPurchaseBuyer] = useState<PlayerId | null>(null);
  const [purchaseAmount, setPurchaseAmount] = useState('');
  const [playersWithoutBoxesAtRoundStart, setPlayersWithoutBoxesAtRoundStart] =
    useState<PlayerId[]>([]);
  const [winner, setWinner] = useState<PlayerId | null>(null);
  const [gameNotice, setGameNotice] = useState<string | null>(null);
  const [isResetOpen, setIsResetOpen] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [centerBanner, setCenterBanner] = useState<CenterBanner | null>(null);
  const [warehousePulse, setWarehousePulse] = useState<{
    player: PlayerId;
    token: number;
  } | null>(null);

  const isAnimatingRef = useRef(false);
  const isMutedRef = useRef(false);
  const animationTokenRef = useRef(0);
  const animationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  isMutedRef.current = isMuted;

  const canStart = WAREHOUSE_ORDER.every(
    (player) => playerNames[player].trim().length > 0,
  );

  // Hydrate saved state on mount.
  useEffect(() => {
    let cancelled = false;
    async function hydrate() {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw || cancelled) return;
        const saved = JSON.parse(raw) as Partial<SavedGameState>;
        if (!saved || typeof saved !== 'object') return;
        if (saved.board && saved.warehouses && saved.boxOwners) {
          setHasStarted(Boolean(saved.hasStarted));
          if (saved.playerNames) setPlayerNames(saved.playerNames);
          setBoard(saved.board);
          setWarehouses(saved.warehouses);
          if (saved.activePlayer) setActivePlayer(saved.activePlayer);
          if (typeof saved.roundNumber === 'number') {
            setRoundNumber(saved.roundNumber);
          }
          setPendingBox(saved.pendingBox ?? null);
          if (saved.phase) setPhase(saved.phase);
          setBoxOwners(saved.boxOwners);
          if (saved.boxLossHistory) setBoxLossHistory(saved.boxLossHistory);
          if (Array.isArray(saved.purchasedBoxes)) {
            setPurchasedBoxes(saved.purchasedBoxes);
          }
          if (Array.isArray(saved.auctionItems)) {
            setAuctionItems(saved.auctionItems);
          }
          if (Array.isArray(saved.playersWithoutBoxesAtRoundStart)) {
            setPlayersWithoutBoxesAtRoundStart(
              saved.playersWithoutBoxesAtRoundStart,
            );
          }
          setWinner(saved.winner ?? null);
          if (typeof saved.isMuted === 'boolean') {
            setIsMuted(saved.isMuted);
          }
        }
      } catch {
        // Ignore invalid or inaccessible storage.
      } finally {
        if (!cancelled) setHasHydrated(true);
      }
    }
    void hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist game state whenever stable state changes.
  useEffect(() => {
    if (!hasHydrated || isAnimating) return;
    const payload: SavedGameState = {
      hasStarted,
      playerNames,
      board,
      warehouses,
      activePlayer,
      roundNumber,
      pendingBox,
      phase,
      boxOwners,
      boxLossHistory,
      purchasedBoxes,
      auctionItems,
      playersWithoutBoxesAtRoundStart,
      winner,
      isMuted,
    };
    void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload)).catch(
      () => {},
    );
  }, [
    hasHydrated,
    isAnimating,
    hasStarted,
    playerNames,
    board,
    warehouses,
    activePlayer,
    roundNumber,
    pendingBox,
    phase,
    boxOwners,
    boxLossHistory,
    purchasedBoxes,
    auctionItems,
    playersWithoutBoxesAtRoundStart,
    winner,
    isMuted,
  ]);

  useEffect(
    () => () => {
      animationTokenRef.current += 1;
      if (animationTimerRef.current) {
        clearTimeout(animationTimerRef.current);
      }
      if (bannerTimerRef.current) {
        clearTimeout(bannerTimerRef.current);
      }
    },
    [],
  );

  // Auto-dismiss timer for center banners.
  useEffect(() => {
    if (bannerTimerRef.current) {
      clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
    if (!centerBanner) return;

    const delay =
      centerBanner.kind === 'capture' ? CAPTURE_BANNER_MS : TURN_BANNER_MS;

    bannerTimerRef.current = setTimeout(() => {
      bannerTimerRef.current = null;
      if (
        centerBanner.kind === 'capture' &&
        centerBanner.nextTurnPlayer !== null
      ) {
        const nextPlayer = centerBanner.nextTurnPlayer;
        setCenterBanner({
          kind: 'turn',
          player: nextPlayer,
          playerName: playerNames[nextPlayer] || nextPlayer,
        });
      } else {
        setCenterBanner(null);
      }
    }, delay);

    return () => {
      if (bannerTimerRef.current) {
        clearTimeout(bannerTimerRef.current);
        bannerTimerRef.current = null;
      }
    };
  }, [centerBanner, playerNames]);

  function dismissBannerNow() {
    if (bannerTimerRef.current) {
      clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
    if (
      centerBanner?.kind === 'capture' &&
      centerBanner.nextTurnPlayer !== null
    ) {
      const nextPlayer = centerBanner.nextTurnPlayer;
      setCenterBanner({
        kind: 'turn',
        player: nextPlayer,
        playerName: playerNames[nextPlayer] || nextPlayer,
      });
    } else {
      setCenterBanner(null);
    }
  }

  function startGame() {
    if (!canStart) return;
    setPlayerNames((current) => ({
      A: current.A.trim(),
      B: current.B.trim(),
      C: current.C.trim(),
    }));
    setHasStarted(true);
  }

  function finishRound(
    finalBoard: Board,
    finalWarehouses: Warehouses,
    eliminatedPlayers = playersWithoutBoxesAtRoundStart,
  ) {
    setPendingBox(null);
    setFlashState(null);
    setBoard(finalBoard);
    const roundWinner = isBoardEmpty(finalBoard)
      ? findWinner(finalWarehouses)
      : null;

    if (roundWinner) {
      setWarehouses(finalWarehouses);
      setWinner(roundWinner);
      setPhase('winner');
      setGameNotice(null);
      setCenterBanner(null);
      playWinSound(isMutedRef.current);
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
    capturedCounts: number[],
  ) {
    setFlashState(null);
    if (result !== 'captured') {
      setPendingBox(result === 'pending' ? nextPendingBox : null);
      setGameNotice(result === 'invalid' ? 'تعذر إكمال التوزيع.' : null);
      isAnimatingRef.current = false;
      setIsAnimating(false);
      return;
    }

    setPendingBox(null);
    const totalCaptured = capturedCounts.reduce((sum, count) => sum + count, 0);

    if (isBoardEmpty(finalBoard)) {
      const roundWinner = findWinner(finalWarehouses);
      finishRound(finalBoard, finalWarehouses);
      if (!roundWinner && capturedCounts.length > 0) {
        setCenterBanner({
          kind: 'capture',
          player,
          playerName: playerNames[player] || player,
          counts: capturedCounts,
          total: totalCaptured,
          nextTurnPlayer: null,
        });
      }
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
      if (capturedCounts.length > 0) {
        setCenterBanner({
          kind: 'capture',
          player,
          playerName: playerNames[player] || player,
          counts: capturedCounts,
          total: totalCaptured,
          nextTurnPlayer: nextPlayer,
        });
      } else {
        setCenterBanner({
          kind: 'turn',
          player: nextPlayer,
          playerName: playerNames[nextPlayer] || nextPlayer,
        });
      }
    }
    isAnimatingRef.current = false;
    setIsAnimating(false);
  }

  function applyAction(
    action: MoveAction,
    player: PlayerId,
    isFirstCaptureAction: boolean,
  ) {
    if (action.kind === 'drop') {
      const tone: FlashTone = action.isFinalDrop ? 'blue' : 'red';
      setFlashState({ box: action.box, tone });

      const storedSeeds = action.warehouseSeeds ?? 0;
      if (storedSeeds > 0 && action.warehousePlayer) {
        playPurchasedDepositSound(isMutedRef.current);
        setWarehousePulse({
          player: action.warehousePlayer,
          token: Date.now() + Math.random(),
        });
      } else if (action.isFinalDrop) {
        playFinalDropSound(isMutedRef.current);
      } else {
        playDropSound(isMutedRef.current);
      }
    } else if (action.kind === 'capture') {
      setFlashState(null);
      if (isFirstCaptureAction) {
        playCaptureSound(isMutedRef.current);
      }
    } else {
      setFlashState(null);
    }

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

  function getFillableForPlayer(player: PlayerId): BoxId[] {
    return getFillableBoxesForPlayer(
      player,
      board,
      boxOwners,
      purchasedBoxes,
      boxLossHistory,
      playersWithoutBoxesAtRoundStart,
    );
  }

  function handleBoxPress(box: BoxId) {
    if (isAnimatingRef.current) return;

    if (phase === 'round-setup') {
      const player = WAREHOUSE_ORDER.find((candidate) =>
        getFillableForPlayer(candidate).includes(box),
      );
      if (!player || board[box] !== 0 || warehouses[player] < 10) return;

      triggerHaptic();
      playDropSound(isMutedRef.current);
      const reclaimed = reclaimBoxDuringSetup(
        { board, boxOwners, warehouses, purchasedBoxes, boxLossHistory },
        box,
        player,
      );
      setBoard(reclaimed.board);
      setWarehouses(reclaimed.warehouses);
      setBoxOwners(reclaimed.boxOwners);
      setPurchasedBoxes(reclaimed.purchasedBoxes);
      setBoxLossHistory(reclaimed.boxLossHistory);
      return;
    }

    if (phase === 'round-auction') {
      const item = auctionItems.find((candidate) => candidate.box === box);
      if (!item) return;
      triggerHaptic();
      setActiveAuctionItem(item);
      setPurchaseBuyer(null);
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
    setSelectedBoxForPlay(box);
    setMovePreview(null);
    setGameNotice(null);
    setCenterBanner(null);
  }

  function getMoveSimulation(box: BoxId) {
    if (phase === 'round1') {
      return simulateMove(board, warehouses, box, activePlayer);
    }
    if (phase === 'round-play') {
      return simulateRoundTwoMove(
        board,
        warehouses,
        box,
        activePlayer,
        boxOwners,
        purchasedBoxes,
      );
    }
    return null;
  }

  function handlePreviewPress(box: BoxId) {
    if (selectedBoxForPlay !== box) return;
    if (phase !== 'round1' && phase !== 'round-play') return;
    const simulation = simulateFullTurn(
      board,
      warehouses,
      box,
      activePlayer,
      phase,
      boxOwners,
      purchasedBoxes,
    );
    if (simulation.result === 'invalid') return;

    setMovePreview({
      box,
      player: activePlayer,
      expectedSeeds: Math.max(
        0,
        simulation.warehouses[activePlayer] - warehouses[activePlayer],
      ),
      continuesTurn: !simulation.isComplete,
    });
    triggerHaptic();
  }

  function handlePlayPress(box: BoxId) {
    if (selectedBoxForPlay !== box) return;
    setMovePreview(null);
    setSelectedBoxForPlay(null);
    executeMove(box);
  }

  function executeMove(box: BoxId) {
    if (isAnimatingRef.current || (phase !== 'round1' && phase !== 'round-play')) {
      return;
    }
    const simulation = getMoveSimulation(box);
    if (!simulation) return;
    if (simulation.result === 'invalid' && simulation.actions.length === 0) {
      return;
    }
    const moveSimulation = simulation;

    setSelectedBoxForPlay(null);
    setMovePreview(null);
    setPendingBox(null);
    setFlashState(null);
    const token = animationTokenRef.current + 1;
    animationTokenRef.current = token;
    isAnimatingRef.current = true;
    setIsAnimating(true);

    let actionIndex = 0;
    let playedCaptureSound = false;
    const stepDelay =
      moveSimulation.actions.length > 30
        ? FAST_ANIMATION_STEP_MS
        : ANIMATION_STEP_MS;

    function animateNextAction() {
      if (token !== animationTokenRef.current) return;

      if (actionIndex >= moveSimulation.actions.length) {
        setBoard(moveSimulation.board);
        setWarehouses(moveSimulation.warehouses);
        finishTurn(
          activePlayer,
          moveSimulation.board,
          moveSimulation.warehouses,
          moveSimulation.result,
          moveSimulation.pendingBox,
          moveSimulation.capturedCounts,
        );
        animationTimerRef.current = null;
        return;
      }

      const action = moveSimulation.actions[actionIndex];
      actionIndex += 1;
      const isFirstCapture = action.kind === 'capture' && !playedCaptureSound;
      if (isFirstCapture) playedCaptureSound = true;

      applyAction(action, activePlayer, isFirstCapture);

      const nextDelay =
        action.kind === 'drop' && action.isFinalDrop
          ? FINAL_DROP_HOLD_MS
          : stepDelay;
      animationTimerRef.current = setTimeout(animateNextAction, nextDelay);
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
    setAuctionItems([]);
    setActiveAuctionItem(null);
    setPendingBox(null);
    setSelectedBoxForPlay(null);
    setMovePreview(null);
    setCenterBanner(null);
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
    const nextActive = firstPlayer ?? starter;
    setActivePlayer(nextActive);
    if (isBoardEmpty(roundBoard)) {
      finishRound(roundBoard, roundWarehouses, eliminatedPlayers);
      return;
    }
    setPhase('round-play');
    setCenterBanner({
      kind: 'turn',
      player: nextActive,
      playerName: playerNames[nextActive] || nextActive,
    });
  }

  function beginRoundAuction() {
    const items = computeAuctionItems(
      board,
      boxOwners,
      purchasedBoxes,
      boxLossHistory,
    );
    setAuctionItems(items);
    setActiveAuctionItem(null);
    setGameNotice(null);
    if (items.length > 0) {
      setPhase('round-auction');
    } else {
      beginRoundPlay();
    }
    triggerHaptic();
  }

  function cancelPurchase() {
    setActiveAuctionItem(null);
    setPurchaseBuyer(null);
    setPurchaseAmount('');
  }

  function completeFreeSplit(item: AuctionItem, chosenPlayer: PlayerId) {
    const updated = createFreeSplitState(
      { boxOwners, warehouses, purchasedBoxes, boxLossHistory, auctionItems },
      item,
      chosenPlayer,
      roundNumber,
    );
    if (!updated) return;

    setBoxOwners(updated.boxOwners);
    setWarehouses(updated.warehouses);
    setPurchasedBoxes(updated.purchasedBoxes);
    setBoxLossHistory(updated.boxLossHistory);
    setAuctionItems(updated.auctionItems);
    setActiveAuctionItem(null);
    setPurchaseBuyer(null);
    setPurchaseAmount('');
    triggerHaptic();

    if (updated.auctionItems.length === 0) {
      beginRoundPlay(board, updated.boxOwners, updated.warehouses);
    }
  }

  function completePurchase() {
    if (!activeAuctionItem || !purchaseBuyer) return;
    const amount = Number(purchaseAmount);
    if (!Number.isSafeInteger(amount) || amount < 0) return;

    const updated = createPaidPurchaseState(
      { boxOwners, warehouses, purchasedBoxes, boxLossHistory, auctionItems },
      activeAuctionItem,
      purchaseBuyer,
      amount,
      roundNumber,
    );
    if (!updated) return;

    setWarehouses(updated.warehouses);
    setBoxOwners(updated.boxOwners);
    setBoxLossHistory(updated.boxLossHistory);
    setPurchasedBoxes(updated.purchasedBoxes);

    setAuctionItems(updated.auctionItems);
    setActiveAuctionItem(null);
    setPurchaseBuyer(null);
    setPurchaseAmount('');

    if (updated.auctionItems.length === 0) {
      beginRoundPlay(board, updated.boxOwners, updated.warehouses);
    }
    triggerHaptic();
  }

  function resetGame() {
    animationTokenRef.current += 1;
    if (animationTimerRef.current) {
      clearTimeout(animationTimerRef.current);
      animationTimerRef.current = null;
    }
    if (bannerTimerRef.current) {
      clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
    isAnimatingRef.current = false;
    setHasStarted(false);
    setPlayerNames({ A: '', B: '', C: '' });
    setBoard(createInitialBoard());
    setWarehouses(createEmptyWarehouses());
    setActivePlayer('A');
    setRoundNumber(1);
    setPendingBox(null);
    setSelectedBoxForPlay(null);
    setMovePreview(null);
    setFlashState(null);
    setPhase('round1');
    setBoxOwners(createInitialBoxOwners());
    setBoxLossHistory(createEmptyBoxLossHistory());
    setPurchasedBoxes([]);
    setAuctionItems([]);
    setActiveAuctionItem(null);
    setPurchaseBuyer(null);
    setPurchaseAmount('');
    setIsAnimating(false);
    setPlayersWithoutBoxesAtRoundStart([]);
    setWinner(null);
    setGameNotice(null);
    setCenterBanner(null);
    setWarehousePulse(null);
    setIsResetOpen(false);
    triggerHaptic();
  }

  function renderScoreBox(box: BoxId) {
    const isSetupSelectable =
      phase === 'round-setup' &&
      WAREHOUSE_ORDER.some(
        (player) =>
          warehouses[player] >= 10 &&
          getFillableForPlayer(player).includes(box),
      );
    const isAuctionSelectable =
      phase === 'round-auction' &&
      auctionItems.some((item) => item.box === box);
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
        selectedForPlay={selectedBoxForPlay === box}
        flashTone={flashState?.box === box ? flashState.tone : null}
        canInteract={canInteract}
        isSetupSelectable={isSetupSelectable}
        isAuctionSelectable={isAuctionSelectable}
        isAnimating={isAnimating}
        onPress={handleBoxPress}
        onPreviewPress={handlePreviewPress}
        onPlayPress={handlePlayPress}
      />
    );
  }

  const needsMoreSetupFill =
    phase === 'round-setup' &&
    WAREHOUSE_ORDER.some(
      (player) =>
        warehouses[player] >= 10 && getFillableForPlayer(player).length > 0,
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
          <View style={styles.topSideSlot} />
          <View style={styles.topTitleGroup}>
            <Text style={[styles.title, { color: colors.foreground }]}>
              المبايعة
            </Text>
            <View
              style={[
                styles.roundBadge,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.tileBorder,
                },
              ]}
              testID="round-badge"
            >
              <Text
                style={[styles.roundBadgeText, { color: colors.primary }]}
              >
                الجولة {roundNumber}
              </Text>
            </View>
          </View>
          <View style={styles.topSideSlot}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
              onPress={() => {
                setIsMuted((current) => !current);
                triggerHaptic();
              }}
              style={({ pressed }) => [
                styles.muteButton,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.tileBorder,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
              testID="toggle-sound"
            >
              <Feather
                name={isMuted ? 'volume-x' : 'volume-2'}
                size={20}
                color={isMuted ? colors.mutedForeground : colors.primary}
              />
            </Pressable>
          </View>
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
              الجولة {roundNumber}: املأ خاناتك أولًا (10 حبات لكل خانة)، ثم
              استرجع أقدم خانة خسرتها إن تبقّى لديك رصيد.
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
            اضغط على كل خانة مميزة لإتمام التقسيم أو المبايعة
          </Text>
        ) : phase === 'round-play' || phase === 'round1' ? (
          <Text
            style={[
              styles.gameNotice,
              { color: colors.primary, textAlign: 'center' },
            ]}
            testID="round-turn"
          >
            دور {playerNames[activePlayer]}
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
              pulseToken={
                warehousePulse?.player === player ? warehousePulse.token : null
              }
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
        visible={centerBanner !== null}
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={dismissBannerNow}
      >
      {centerBanner ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="إغلاق اللافتة"
          onPress={dismissBannerNow}
          style={[
            styles.bannerOverlay,
            centerBanner.kind === 'turn' ? styles.fullscreenTurnOverlay : null,
          ]}
          testID={
            centerBanner.kind === 'capture' ? 'capture-banner' : 'turn-banner'
          }
        >
          <View
            style={[
              styles.bannerCard,
              centerBanner.kind === 'turn' ? styles.fullscreenTurnCard : null,
              {
                backgroundColor: colors.card,
                borderColor: getPlayerColor(centerBanner.player, colors),
              },
            ]}
          >
            {centerBanner.kind === 'capture' ? (
              <>
                <Text
                  style={[
                    styles.bannerTitle,
                    { color: colors.foreground },
                  ]}
                >
                  {centerBanner.total === 1
                    ? `حصل ${centerBanner.playerName} على حرتوشة`
                    : centerBanner.counts.length === 1
                    ? `حصل ${centerBanner.playerName} على ${centerBanner.total}`
                    : `حصل ${centerBanner.playerName} على`}
                </Text>
                {centerBanner.counts.length > 1 ? (
                  <Text
                    style={[
                      styles.bannerEquation,
                      { color: getPlayerColor(centerBanner.player, colors) },
                    ]}
                  >
                    {`${centerBanner.counts.join(' + ')} = ${centerBanner.total}`}
                  </Text>
                ) : null}
                <Text
                  style={[
                    styles.bannerHint,
                    { color: colors.mutedForeground },
                  ]}
                >
                  اضغط للمتابعة فورًا
                </Text>
              </>
            ) : (
              <>
                <Text
                  style={[
                    styles.bannerTurnTitle,
                    { color: getPlayerColor(centerBanner.player, colors) },
                  ]}
                >
                  دور {centerBanner.playerName}
                </Text>
                <Text
                  style={[
                    styles.bannerHint,
                    { color: colors.mutedForeground },
                  ]}
                >
                  اضغط للبدء فورًا
                </Text>
              </>
            )}
          </View>
        </Pressable>
      ) : null}
      </Modal>

      <Modal
        animationType="fade"
        transparent
        visible={activeAuctionItem !== null}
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
            {activeAuctionItem?.mode === 'free-split' ? (
              <>
                <Text
                  style={[styles.confirmTitle, { color: colors.foreground }]}
                >
                  تقسيم خانتين بالتساوي
                </Text>
                <Text
                  style={[
                    styles.confirmDescription,
                    { color: colors.mutedForeground },
                  ]}
                >
                  {`فرغت خانتان لـ ${
                    playerNames[activeAuctionItem.originalOwner]
                  } معًا. من يأخذ هذه الخانة؟ ستذهب الخانة الثانية تلقائيًا للاعب الآخر دون دفع أي حبات.`}
                </Text>
                <View style={styles.confirmActions}>
                  {WAREHOUSE_ORDER.filter(
                    (player) => player !== activeAuctionItem.originalOwner,
                  ).map((player) => (
                    <Pressable
                      key={player}
                      accessibilityRole="button"
                      onPress={() => completeFreeSplit(activeAuctionItem, player)}
                      style={({ pressed }) => [
                        styles.confirmButton,
                        {
                          backgroundColor: colors.secondary,
                          opacity: pressed ? 0.72 : 1,
                        },
                      ]}
                      testID={`free-split-${player}`}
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
            ) : activeAuctionItem && !purchaseBuyer ? (
              <>
                <Text
                  style={[styles.confirmTitle, { color: colors.foreground }]}
                >
                  مبايعة خانة فارغة
                </Text>
                <Text
                  style={[
                    styles.confirmDescription,
                    { color: colors.mutedForeground },
                  ]}
                >
                  {activeAuctionItem.reAuctionFromRound !== undefined
                    ? `استرجع ${
                        playerNames[activeAuctionItem.originalOwner]
                      } إحدى خانتيه، لذا تُعرض هذه الخانة للمبايعة من جديد. من يشتريها؟`
                    : `خانة ${
                        playerNames[activeAuctionItem.originalOwner]
                      } أصبحت فارغة. من يشتريها؟`}
                </Text>
                <View style={styles.confirmActions}>
                  {WAREHOUSE_ORDER.filter(
                    (player) => player !== activeAuctionItem.originalOwner,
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
            ) : activeAuctionItem && purchaseBuyer ? (
              <>
                <Text
                  style={[styles.confirmTitle, { color: colors.foreground }]}
                >
                  مبايعة خانة فارغة
                </Text>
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
                          player !== activeAuctionItem.originalOwner &&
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
        visible={movePreview !== null}
        onRequestClose={() => setMovePreview(null)}
      >
        <View
          style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}
        >
          <View
            style={[
              styles.confirmCard,
              styles.previewCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View
              style={[styles.confirmIcon, { backgroundColor: colors.accent }]}
            >
              <Text style={styles.previewFlag}>🚩</Text>
            </View>
            <Text style={[styles.confirmTitle, { color: colors.foreground }]}>
              معاينة الحصاد
            </Text>
            <Text
              style={[
                styles.confirmDescription,
                { color: colors.mutedForeground },
              ]}
            >
              {`إذا لعب ${movePreview ? playerNames[movePreview.player] : ''} من الخانة المحددة، فالمتوقع أن يكسب:`}
            </Text>
            <Text
              style={[styles.previewYield, { color: colors.primary }]}
              testID="move-preview-yield"
            >
              {formatPreviewYield(movePreview?.expectedSeeds ?? 0)}
            </Text>
            {movePreview?.continuesTurn ? (
              <Text
                style={[
                  styles.previewContinuation,
                  { color: colors.mutedForeground },
                ]}
              >
                هذه التوزيعة لا تنهي الدور؛ سيتابع اللاعب من الخانة الأخيرة.
              </Text>
            ) : null}
            <View style={styles.confirmActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setMovePreview(null)}
                style={({ pressed }) => [
                  styles.confirmButton,
                  {
                    backgroundColor: colors.primary,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
                testID="close-move-preview"
              >
                <Text
                  style={[
                    styles.confirmButtonText,
                    { color: colors.primaryForeground },
                  ]}
                >
                  إغلاق
                </Text>
              </Pressable>
            </View>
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
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  topLine: {
    minHeight: 72,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  topSideSlot: {
    width: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitleGroup: {
    alignItems: 'center',
    gap: 2,
  },
  title: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 34,
    fontWeight: '700',
    lineHeight: 44,
    textAlign: 'center',
  },
  roundBadge: {
    paddingHorizontal: 12,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  roundBadgeText: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
  },
  muteButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  board: {
    flex: 1,
    minHeight: 360,
    justifyContent: 'space-between',
    paddingTop: 8,
    paddingBottom: 16,
  },
  topPlayer: {
    alignItems: 'center',
    gap: 4,
  },
  topBoxes: {
    flexDirection: 'row',
    gap: 8,
  },
  boardPlayerName: {
    fontFamily: 'Amiri_700Bold',
    fontWeight: '700',
    textAlign: 'center',
  },
  topPlayerName: {
    maxWidth: 230,
    fontSize: 23,
    lineHeight: 32,
  },
  sidePlayerName: {
    maxWidth: 68,
    fontSize: 17,
    lineHeight: 24,
  },
  sidePlayers: {
    flex: 1,
    minHeight: 240,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 18,
  },
  sidePlayer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  verticalBoxes: {
    flexDirection: 'column',
    gap: 8,
  },
  scoreBox: {
    width: 72,
    height: 72,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  scoreBoxWrap: {
    width: 72,
    height: 72,
    position: 'relative',
    overflow: 'visible',
  },
  scoreBoxWrapSelected: {
    zIndex: 20,
    elevation: 5,
  },
  boxActionControls: {
    position: 'absolute',
    top: -36,
    left: -8,
    right: -8,
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    zIndex: 10,
    elevation: 6,
  },
  boxFlagButton: {
    minWidth: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 17,
  },
  boxPlayButton: {
    minWidth: 48,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderWidth: 1,
    borderRadius: 17,
  },
  boxPlayFlag: {
    fontSize: 15,
    lineHeight: 20,
  },
  boxPlayText: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 19,
  },
  score: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 28,
    fontWeight: '700',
    lineHeight: 36,
    fontVariant: ['tabular-nums'],
  },
  scoreWithOwner: {
    fontSize: 22,
    lineHeight: 26,
  },
  boxOwnerName: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 16,
    textAlign: 'center',
    maxWidth: '100%',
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
    overflow: 'visible',
  },
  plusOneBadge: {
    position: 'absolute',
    top: -10,
    right: 8,
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 999,
    zIndex: 5,
  },
  plusOneText: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 17,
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
  bannerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(8, 10, 8, 0.56)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    zIndex: 50,
  },
  fullscreenTurnOverlay: {
    padding: 0,
  },
  bannerCard: {
    width: '100%',
    maxWidth: 330,
    borderWidth: 2,
    borderRadius: 22,
    paddingHorizontal: 22,
    paddingVertical: 20,
    alignItems: 'center',
    gap: 6,
  },
  fullscreenTurnCard: {
    flex: 1,
    width: '100%',
    maxWidth: '100%',
    borderRadius: 0,
    borderWidth: 0,
    justifyContent: 'center',
  },
  bannerTitle: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 24,
    fontWeight: '700',
    lineHeight: 34,
    textAlign: 'center',
  },
  bannerEquation: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 30,
    fontWeight: '700',
    lineHeight: 40,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  bannerTurnTitle: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 28,
    fontWeight: '700',
    lineHeight: 40,
    textAlign: 'center',
  },
  bannerHint: {
    fontFamily: 'Amiri_400Regular',
    fontSize: 13,
    lineHeight: 19,
    marginTop: 4,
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
  previewCard: {
    maxWidth: 380,
  },
  previewFlag: {
    fontSize: 23,
    lineHeight: 30,
  },
  previewYield: {
    fontFamily: 'Amiri_700Bold',
    fontSize: 31,
    fontWeight: '700',
    lineHeight: 42,
    textAlign: 'center',
    marginTop: 8,
  },
  previewContinuation: {
    fontFamily: 'Amiri_400Regular',
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    marginTop: 6,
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
    textAlign: 'center',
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
