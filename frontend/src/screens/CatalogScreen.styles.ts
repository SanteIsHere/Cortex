import { StyleSheet } from 'react-native';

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
        fontSize: 24,
        fontWeight: '800',
        marginBottom: 34,
    },

    sidebarSection: {
        marginBottom: 30,
    },

    sidebarSectionTitle: {
        color: '#71717A',
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 1.2,
        marginBottom: 10,
    },

    sidebarItem: {
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 8,
        marginBottom: 3,
    },

    sidebarItemText: {
        color: '#A1A1AA',
        fontSize: 14,
        fontWeight: '500',
    },

    sidebarActiveItem: {
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 8,
        marginBottom: 3,
        backgroundColor: '#202024',
    },

    sidebarActiveText: {
        color: '#FFFFFF',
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
        fontSize: 14,
        fontWeight: '600',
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
        fontSize: 42,
        lineHeight: 48,
        fontWeight: '900',
        letterSpacing: -1,
    },

    pageSubtitle: {
        color: '#A1A1AA',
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
        fontSize: 22,
        fontWeight: '800',
    },

    resultsCount: {
        color: '#71717A',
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
        fontSize: 30,
        marginBottom: 8,
    },

    placeholderText: {
        color: '#71717A',
        fontSize: 12,
    },

    gameContent: {
        padding: 14,
    },

    gameTitle: {
        color: '#FFFFFF',
        fontSize: 18,
        lineHeight: 22,
        fontWeight: '800',
        marginBottom: 8,
    },

    gameGenre: {
        color: '#22C55E',
        fontSize: 12,
        fontWeight: '700',
        marginBottom: 7,
    },

    platformText: {
        color: '#A1A1AA',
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
        fontSize: 14,
        marginTop: 14,
        textAlign: 'center',
    },

    emptyTitle: {
        color: '#FFFFFF',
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
        fontSize: 16,
        fontWeight: '700',
        marginBottom: 6,
    },

    errorText: {
        color: '#A1A1AA',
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
        maxWidth: 520,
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

    modalContent: {
        padding: 22,
    },

    modalTitle: {
        color: '#FFFFFF',
        fontSize: 25,
        lineHeight: 30,
        fontWeight: '900',
        marginBottom: 6,
    },

    modalGenre: {
        color: '#22C55E',
        fontSize: 13,
        fontWeight: '700',
        marginBottom: 22,
    },

    modalLabel: {
        color: '#71717A',
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 1,
        textTransform: 'uppercase',
        marginTop: 12,
        marginBottom: 5,
    },

    modalValue: {
        color: '#E4E4E7',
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
        fontSize: 14,
        fontWeight: '800',
    },
});