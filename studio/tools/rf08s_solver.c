/*
 * In-memory FM11RF08S Backdoored Static Nested solver for Chameleon Studio.
 * Implements exact math from firmware-repo/software/src/staticnested_1nt.c,
 * staticnested_2x1nt_rf08s.c, and staticnested_2x1nt_rf08s_1key.c (Doegox, 2024,
 * IACR ePrint 2024/1275) with O(N + M) seednt16 bitmap intersection and no
 * temporary disk files.
 */

#include <inttypes.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "common.h"
#include "crapto1.h"
#include "parity.h"

static uint16_t i_lfsr16[1 << 16];
static uint16_t s_lfsr16[1 << 16];

static void init_lfsr16_table(void) {
    uint16_t x = 1;
    for (uint16_t i = 1; i; ++i) {
        i_lfsr16[(x & 0xff) << 8 | x >> 8] = i;
        s_lfsr16[i] = (x & 0xff) << 8 | x >> 8;
        x = x >> 1 | (x ^ x >> 2 ^ x >> 3 ^ x >> 5) << 15;
    }
}

static uint16_t prev_lfsr16(uint16_t nonce) {
    uint16_t i = i_lfsr16[nonce];
    if (i <= 1) {
        i = 0xffff;
    } else {
        i--;
    }
    return s_lfsr16[i];
}

static uint16_t compute_seednt16_nt32(uint32_t nt32, uint64_t key) {
    static const uint8_t a[] = {0, 8, 9, 4, 6, 11, 1, 15, 12, 5, 2, 13, 10, 14, 3, 7};
    static const uint8_t b[] = {0, 13, 1, 14, 4, 10, 15, 7, 5, 3, 8, 6, 9, 2, 12, 11};
    uint16_t nt = (uint16_t)(nt32 >> 16);
    uint8_t prev = 14;
    for (uint8_t i = 0; i < prev; i++) {
        nt = prev_lfsr16(nt);
    }
    const uint8_t prevoff = 8;
    bool odd = true;

    for (uint8_t i = 0; i < 6 * 8; i += 8) {
        if (odd) {
            nt ^= (a[(key >> i) & 0xF]);
            nt ^= (b[(key >> i >> 4) & 0xF]) << 4;
        } else {
            nt ^= (b[(key >> i) & 0xF]);
            nt ^= (a[(key >> i >> 4) & 0xF]) << 4;
        }
        odd = !odd;
        prev += prevoff;
        for (uint8_t j = 0; j < prevoff; j++) {
            nt = prev_lfsr16(nt);
        }
    }
    return nt;
}

static uint64_t *generate_1nt_keys(uint32_t authuid, uint32_t nt, uint32_t nt_enc, uint8_t nt_par_err, uint32_t *out_count) {
    *out_count = 0;
    uint32_t cap = 1U << 18;
    uint64_t *keys = (uint64_t *)malloc((size_t)cap * sizeof(uint64_t));
    if (!keys) return NULL;

    uint32_t ks1 = nt ^ nt_enc;
    struct Crypto1State *revstate_start = lfsr_recovery32(ks1, nt ^ authuid);
    if (!revstate_start) {
        free(keys);
        return NULL;
    }
    struct Crypto1State *s = crypto1_create(0);
    if (!s) {
        crypto1_destroy(revstate_start);
        free(keys);
        return NULL;
    }

    uint8_t nt_par_enc =
        ((((nt_par_err >> 3) & 1) ^ oddparity8((nt_enc >> 24) & 0xFF)) << 3) |
        ((((nt_par_err >> 2) & 1) ^ oddparity8((nt_enc >> 16) & 0xFF)) << 2) |
        ((((nt_par_err >> 1) & 1) ^ oddparity8((nt_enc >> 8) & 0xFF)) << 1) |
        (((nt_par_err & 1) ^ oddparity8(nt_enc & 0xFF)) << 0);

    uint8_t lastpar1 = oddparity8((uint8_t)(nt & 0xFF));
    uint32_t count = 0;
    struct Crypto1State *rev = revstate_start;
    while ((rev->odd != 0x0U) || (rev->even != 0x0U)) {
        uint64_t lfsr = 0;
        lfsr_rollback_word(rev, nt ^ authuid, 0);
        crypto1_get_lfsr(rev, &lfsr);

        crypto1_init(s, lfsr);
        crypto1_word(s, nt ^ authuid, 0);
        uint32_t ks2 = crypto1_word(s, 0, 0);
        uint8_t kslastp = (uint8_t)((ks2 >> 24) & 1U);
        uint8_t lastpar2 = (uint8_t)((nt_par_enc & 1U) ^ kslastp);
        if (lastpar1 == lastpar2) {
            if (count >= cap) {
                uint32_t new_cap = cap * 2U;
                uint64_t *tmp = (uint64_t *)realloc(keys, (size_t)new_cap * sizeof(uint64_t));
                if (!tmp) break;
                keys = tmp;
                cap = new_cap;
            }
            keys[count++] = lfsr;
        }
        rev++;
    }

    crypto1_destroy(s);
    crypto1_destroy(revstate_start);
    *out_count = count;
    return keys;
}

static uint32_t parse_u32_hex(const char *s) {
    return (uint32_t)strtoul(s, NULL, 16);
}

static uint64_t parse_u64_hex(const char *s) {
    return (uint64_t)strtoull(s, NULL, 16);
}

static int cmd_filter(int argc, char **argv) {
    if (argc < 9) {
        fprintf(stderr, "Usage: %s filter <uid_hex> <nt_a_hex> <nt_enc_a_hex> <par_a_hex> <nt_b_hex> <nt_enc_b_hex> <par_b_hex> [a|b]\n", argv[0]);
        return 1;
    }
    uint32_t uid = parse_u32_hex(argv[2]);
    uint32_t nt_a = parse_u32_hex(argv[3]);
    uint32_t nt_enc_a = parse_u32_hex(argv[4]);
    uint8_t par_a = (uint8_t)parse_u32_hex(argv[5]);
    uint32_t nt_b = parse_u32_hex(argv[6]);
    uint32_t nt_enc_b = parse_u32_hex(argv[7]);
    uint8_t par_b = (uint8_t)parse_u32_hex(argv[8]);
    bool emit_a = (argc >= 10 && (argv[9][0] == 'a' || argv[9][0] == 'A'));

    init_lfsr16_table();

    uint32_t count_a = 0, count_b = 0;
    uint64_t *keys_a = generate_1nt_keys(uid, nt_a, nt_enc_a, par_a, &count_a);
    uint64_t *keys_b = generate_1nt_keys(uid, nt_b, nt_enc_b, par_b, &count_b);
    if (!keys_a || !keys_b) {
        free(keys_a);
        free(keys_b);
        fprintf(stderr, "OOM\n");
        return 1;
    }

    if (nt_a == nt_b) {
        /* Same clear nonce: cannot narrow via seednt16 intersection, emit raw candidate list. */
        uint64_t *src = emit_a ? keys_a : keys_b;
        uint32_t n = emit_a ? count_a : count_b;
        for (uint32_t i = 0; i < n; i++) {
            printf("%012" PRIx64 "\n", src[i]);
        }
        free(keys_a);
        free(keys_b);
        return 0;
    }

    uint8_t *seen = (uint8_t *)calloc(1 << 16, sizeof(uint8_t));
    if (!seen) {
        free(keys_a);
        free(keys_b);
        fprintf(stderr, "OOM\n");
        return 1;
    }

    if (emit_a) {
        for (uint32_t j = 0; j < count_b; j++) {
            seen[compute_seednt16_nt32(nt_b, keys_b[j])] = 1;
        }
        for (uint32_t i = 0; i < count_a; i++) {
            if (seen[compute_seednt16_nt32(nt_a, keys_a[i])]) {
                printf("%012" PRIx64 "\n", keys_a[i]);
            }
        }
    } else {
        for (uint32_t i = 0; i < count_a; i++) {
            seen[compute_seednt16_nt32(nt_a, keys_a[i])] = 1;
        }
        for (uint32_t j = 0; j < count_b; j++) {
            if (seen[compute_seednt16_nt32(nt_b, keys_b[j])]) {
                printf("%012" PRIx64 "\n", keys_b[j]);
            }
        }
    }

    free(seen);
    free(keys_a);
    free(keys_b);
    return 0;
}

static int cmd_onekey(int argc, char **argv) {
    if (argc < 8) {
        fprintf(stderr, "Usage: %s onekey <uid_hex> <nt_known_hex> <key_known_hex> <nt_target_hex> <nt_enc_target_hex> <par_target_hex>\n", argv[0]);
        return 1;
    }
    uint32_t uid = parse_u32_hex(argv[2]);
    uint32_t nt_known = parse_u32_hex(argv[3]);
    uint64_t key_known = parse_u64_hex(argv[4]);
    uint32_t nt_target = parse_u32_hex(argv[5]);
    uint32_t nt_enc_target = parse_u32_hex(argv[6]);
    uint8_t par_target = (uint8_t)parse_u32_hex(argv[7]);

    init_lfsr16_table();

    uint32_t count = 0;
    uint64_t *keys = generate_1nt_keys(uid, nt_target, nt_enc_target, par_target, &count);
    if (!keys) {
        fprintf(stderr, "OOM\n");
        return 1;
    }

    if (nt_known == nt_target) {
        for (uint32_t i = 0; i < count; i++) {
            printf("%012" PRIx64 "\n", keys[i]);
        }
        free(keys);
        return 0;
    }

    uint16_t seed_known = compute_seednt16_nt32(nt_known, key_known);
    for (uint32_t i = 0; i < count; i++) {
        if (compute_seednt16_nt32(nt_target, keys[i]) == seed_known) {
            printf("%012" PRIx64 "\n", keys[i]);
        }
    }

    free(keys);
    return 0;
}

int main(int argc, char **argv) {
    if (argc < 2) {
        fprintf(stderr, "Usage: %s <filter|onekey> ...\n", argv[0]);
        return 1;
    }
    if (strcmp(argv[1], "filter") == 0) {
        return cmd_filter(argc, argv);
    }
    if (strcmp(argv[1], "onekey") == 0) {
        return cmd_onekey(argc, argv);
    }
    fprintf(stderr, "Unknown subcommand: %s\n", argv[1]);
    return 1;
}
