import { Platform, StyleSheet } from 'react-native';

// System fonts only. Android's bundled serif is the fallback when Times is absent.
const catalogFontFamily = Platform.select({
    web: '"Times New Roman", Times, serif',
    ios: 'Times New Roman',
    android: 'serif',
    default: 'Times New Roman',
});

export const styles = StyleSheet.create({
    safeArea: {
        flex: 1,
        backgroundColor: '#0B0B0D',
    },

    page: {
        flex: 1,
        flexDirection: 'row',
        backgroundColor: '#0B0B0D',
    },

    // -------------------------
    // Sidebar
    // -------------------------

    sidebar: {
        width: 230,
        backgroundColor: '#101012',
        borderRightWidth: 1,
        borderRightColor: '#29292E',
        paddingHorizontal: 20,
        paddingTop: 28,
        paddingBottom: 24,
    },

    brand: {
        color: '#FFFFFF',
        fontFamily: catalogFontFamily,
        fontSize: 24,
        fontWeight: '800',
        marginBottom: 34,
    },

    sidebarSection: {
        marginBottom: 30,
    },

    sidebarSectionTitle: {
        color: '#71717A',
        fontFamily: catalogFontFamily,
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 1.2,
        marginBottom: 10,
    },

    sidebarItem: {
        borderLeftWidth: 2,
        borderLeftColor: 'transparent',
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 8,
        marginBottom: 3,
    },

    sidebarItemText: {
        color: '#A1A1AA',
        fontFamily: catalogFontFamily,
        fontSize: 14,
        fontWeight: '500',
    },

    sidebarActiveItem: {
        borderLeftWidth: 2,
        borderLeftColor: '#22C55E',
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 8,
        marginBottom: 3,
        backgroundColor: '#202024',
    },

    sidebarActiveText: {
        color: '#FFFFFF',
        fontFamily: catalogFontFamily,
        fontSize: 14,
        fontWeight: '700',
    },

    backButton: {
        marginTop: 'auto',
        paddingVertical: 12,
        paddingHorizontal: 12,
        borderRadius: 8,
        backgroundColor: '#17171A',
        borderWidth: 1,
        borderColor: '#29292E',
    },

    mobileBackButton: {
        alignSelf: 'flex-start',
        paddingVertical: 8,
        marginBottom: 16,
    },

    backButtonText: {
        color: '#A1A1AA',
        fontFamily: catalogFontFamily,
        fontSize: 14,
        fontWeight: '600',
    },

    sidebarGenres: {
        flexShrink: 1,
    },

    genreToggleText: {
        color: '#22C55E',
        fontFamily: catalogFontFamily,
        fontSize: 13,
        fontWeight: '600',
    },

    mobileGenres: {
        marginBottom: 20,
        flexGrow: 0,
    },

    genreChip: {
        paddingVertical: 9,
        paddingHorizontal: 14,
        marginRight: 8,
        borderRadius: 8,
        backgroundColor: '#17171A',
        borderWidth: 1,
        borderColor: '#29292E',
    },

    genreChipSelected: {
        borderColor: '#22C55E',
        backgroundColor: '#202024',
    },

    loadMoreContainer: {
        alignItems: 'center',
        paddingVertical: 20,
    },

    loadMoreButton: {
        backgroundColor: '#22C55E',
        borderRadius: 9,
        paddingVertical: 13,
        paddingHorizontal: 28,
        marginTop: 12,
        minWidth: 150,
        alignItems: 'center',
    },

    loadMoreDisabled: {
        opacity: 0.65,
    },

    // -------------------------
    // Main content
    // -------------------------

    mainContent: {
        flex: 1,
        backgroundColor: '#0B0B0D',
    },

    catalogContent: {
        paddingHorizontal: 28,
        paddingTop: 26,
        paddingBottom: 50,
    },

    hero: {
        marginBottom: 24,
    },

    pageTitle: {
        color: '#FFFFFF',
        fontFamily: catalogFontFamily,
        fontSize: 42,
        lineHeight: 48,
        fontWeight: '900',
        letterSpacing: -1,
    },

    pageSubtitle: {
        color: '#A1A1AA',
        fontFamily: catalogFontFamily,
        fontSize: 15,
        marginTop: 6,
        lineHeight: 22,
    },

    // -------------------------
    // Search
    // -------------------------

    searchRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 28,
    },

    searchInput: {
        flex: 1,
        height: 48,
        backgroundColor: '#17171A',
        borderWidth: 1,
        borderColor: '#29292E',
        borderRadius: 10,
        paddingHorizontal: 16,
        color: '#FFFFFF',
        fontFamily: catalogFontFamily,
        fontSize: 15,
        outlineStyle: 'none',
    } as any,

    searchButton: {
        height: 48,
        minWidth: 100,
        marginLeft: 10,
        paddingHorizontal: 20,
        borderRadius: 10,
        backgroundColor: '#22C55E',
        justifyContent: 'center',
        alignItems: 'center',
    },

    searchButtonText: {
        color: '#07110A',
        fontFamily: catalogFontFamily,
        fontSize: 14,
        fontWeight: '800',
    },

    // -------------------------
    // Results
    // -------------------------

    resultsHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-end',
        marginBottom: 18,
    },

    resultsTitle: {
        color: '#FFFFFF',
        fontFamily: catalogFontFamily,
        fontSize: 22,
        fontWeight: '800',
    },

    resultsCount: {
        color: '#71717A',
        fontFamily: catalogFontFamily,
        fontSize: 13,
        marginTop: 4,
    },

    columnWrapper: {
        gap: 18,
    },

    cardColumn: {
        flex: 1,
        minWidth: 0,
        marginBottom: 18,
    },

    cardColumnSingle: {
        width: '100%',
    },

    // -------------------------
    // Game card
    // -------------------------

    gameCard: {
        flex: 1,
        backgroundColor: '#17171A',
        borderRadius: 12,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: '#242428',
    },

    cardInteraction: {
        flex: 1,
    },

    gameCardHovered: {
        borderColor: '#45454D',
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.35,
        shadowRadius: 14,
        elevation: 6,
    },

    controlHovered: {
        shadowColor: '#22C55E',
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.18,
        shadowRadius: 6,
    },

    gameImageFrame: {
        height: 185,
        overflow: 'hidden',
        backgroundColor: '#202024',
    },

    gameImage: {
        width: '100%',
        height: 185,
        backgroundColor: '#202024',
    },

    imagePlaceholder: {
        justifyContent: 'center',
        alignItems: 'center',
        padding: 16,
    },

    placeholderIcon: {
        fontFamily: catalogFontFamily,
        fontSize: 30,
        marginBottom: 8,
    },

    placeholderText: {
        color: '#71717A',
        fontFamily: catalogFontFamily,
        fontSize: 12,
    },

    gameContent: {
        padding: 14,
    },

    gameTitle: {
        color: '#FFFFFF',
        fontFamily: catalogFontFamily,
        fontSize: 18,
        lineHeight: 22,
        fontWeight: '800',
        marginBottom: 8,
    },

    gameGenre: {
        color: '#22C55E',
        fontFamily: catalogFontFamily,
        fontSize: 12,
        fontWeight: '700',
        marginBottom: 7,
    },

    platformText: {
        color: '#A1A1AA',
        fontFamily: catalogFontFamily,
        fontSize: 12,
        lineHeight: 17,
        minHeight: 34,
    },

    cardFooter: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginTop: 14,
        paddingTop: 12,
        borderTopWidth: 1,
        borderTopColor: '#29292E',
    },

    releaseDate: {
        color: '#71717A',
        fontFamily: catalogFontFamily,
        fontSize: 11,
        flex: 1,
        marginRight: 8,
    },

    sourceBadge: {
        backgroundColor: '#202024',
        borderRadius: 5,
        paddingHorizontal: 7,
        paddingVertical: 4,
    },

    sourceBadgeText: {
        color: '#A1A1AA',
        fontFamily: catalogFontFamily,
        fontSize: 9,
        fontWeight: '800',
        letterSpacing: 0.5,
    },

    // -------------------------
    // Loading / errors / empty
    // -------------------------

    stateContainer: {
        paddingVertical: 60,
        alignItems: 'center',
        justifyContent: 'center',
    },

    stateText: {
        color: '#A1A1AA',
        fontFamily: catalogFontFamily,
        fontSize: 14,
        marginTop: 14,
        textAlign: 'center',
    },

    emptyTitle: {
        color: '#FFFFFF',
        fontFamily: catalogFontFamily,
        fontSize: 20,
        fontWeight: '700',
    },

    errorContainer: {
        backgroundColor: '#17171A',
        borderWidth: 1,
        borderColor: '#3F2426',
        borderRadius: 12,
        padding: 20,
        marginBottom: 24,
    },

    errorTitle: {
        color: '#FFFFFF',
        fontFamily: catalogFontFamily,
        fontSize: 16,
        fontWeight: '700',
        marginBottom: 6,
    },

    errorText: {
        color: '#A1A1AA',
        fontFamily: catalogFontFamily,
        fontSize: 13,
        lineHeight: 19,
    },

    retryButton: {
        alignSelf: 'flex-start',
        marginTop: 14,
        backgroundColor: '#22C55E',
        borderRadius: 8,
        paddingVertical: 9,
        paddingHorizontal: 16,
    },

    retryButtonText: {
        color: '#07110A',
        fontFamily: catalogFontFamily,
        fontSize: 13,
        fontWeight: '800',
    },

    // -------------------------
    // Details modal
    // -------------------------

    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.82)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },

    modalCard: {
        width: '100%',
        maxWidth: 640,
        maxHeight: '90%',
        backgroundColor: '#17171A',
        borderRadius: 16,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: '#29292E',
    },

    modalImage: {
        width: '100%',
        height: 240,
        backgroundColor: '#202024',
    },

    modalScroll: {
        flexShrink: 1,
    },

    detailsLoading: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 20,
    },

    detailsLoadingText: {
        color: '#A1A1AA',
        fontFamily: catalogFontFamily,
        fontSize: 13,
        marginLeft: 10,
    },

    detailsError: {
        color: '#FCA5A5',
        fontFamily: catalogFontFamily,
        fontSize: 13,
        lineHeight: 19,
        marginTop: 16,
    },

    modalDescription: {
        color: '#D4D4D8',
        fontFamily: catalogFontFamily,
        fontSize: 16,
        lineHeight: 25,
    },

    descriptionContainer: {
        position: 'relative',
        overflow: 'hidden',
    },

    descriptionMeasurement: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        opacity: 0,
        pointerEvents: 'none',
    },

    readMoreButton: {
        alignSelf: 'flex-start',
        paddingVertical: 10,
        marginTop: 4,
    },

    readMoreText: {
        fontFamily: catalogFontFamily,
        color: '#4ADE80',
        fontSize: 15,
        fontWeight: '700',
    },

    websiteButton: {
        borderWidth: 1,
        borderColor: '#22C55E',
        borderRadius: 9,
        alignItems: 'center',
        paddingVertical: 12,
        marginTop: 20,
    },

    websiteButtonText: {
        color: '#22C55E',
        fontFamily: catalogFontFamily,
        fontSize: 14,
        fontWeight: '700',
    },

    modalContent: {
        padding: 22,
    },

    modalTitle: {
        color: '#FFFFFF',
        fontFamily: catalogFontFamily,
        fontSize: 25,
        lineHeight: 30,
        fontWeight: '900',
        marginBottom: 6,
    },

    modalGenre: {
        color: '#22C55E',
        fontFamily: catalogFontFamily,
        fontSize: 13,
        fontWeight: '700',
        marginBottom: 22,
    },

    modalLabel: {
        color: '#71717A',
        fontFamily: catalogFontFamily,
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 1,
        textTransform: 'uppercase',
        marginTop: 12,
        marginBottom: 5,
    },

    modalValue: {
        color: '#E4E4E7',
        fontFamily: catalogFontFamily,
        fontSize: 14,
        lineHeight: 20,
    },

    modalNotice: {
        backgroundColor: '#202024',
        borderRadius: 8,
        padding: 12,
        marginTop: 20,
    },

    modalNoticeText: {
        color: '#A1A1AA',
        fontFamily: catalogFontFamily,
        fontSize: 12,
        lineHeight: 18,
    },

    closeButton: {
        backgroundColor: '#22C55E',
        borderRadius: 9,
        alignItems: 'center',
        paddingVertical: 12,
        marginTop: 20,
    },

    closeButtonText: {
        color: '#07110A',
        fontFamily: catalogFontFamily,
        fontSize: 14,
        fontWeight: '800',
    },
});
