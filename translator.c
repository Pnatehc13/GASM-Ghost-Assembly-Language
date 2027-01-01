#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "gasm.h"

static const opcode* find_opcode(const char* name) {
    for (int i = 0; OCT[i].op != -1; i++) {
        if (strcmp(name, OCT[i].name) == 0) {
            return &OCT[i];
        }
    }
    return NULL;
}

int main(int argc, char* argv[]) {
    if (argc < 2) {
        printf("Usage: %s <output.gasm>\n", argv[0]);
        return 1;
    }

    FILE* file = fopen(argv[1], "r");
    if (!file) {
        printf("Error opening text file.\n");
        return 1;
    }

    char line[256];
    char op_name[64];
    int ip = 0;

    printf("=== TEXT GASM MEMORY MAPPER ===\n\n");
    printf("IP      | Opcode  | Instruction Line\n");
    printf("------------------------------------\n");

    while (fgets(line, sizeof(line), file)) {
        char clean[256];
        strncpy(clean, line, sizeof(clean) - 1);
        clean[sizeof(clean) - 1] = '\0';
        char* comment = strchr(clean, ';');
        if (comment) *comment = '\0';

        if (sscanf(clean, "%63s", op_name) < 1) continue;

        if (strncmp(op_name, "global_", 7) == 0) {
            printf("[DATA ] | ------- | %s", line);
            continue;
        }

        const opcode* info = find_opcode(op_name);
        if (!info) {
            printf("[%05d] | ?????   | UNKNOWN INSTR: %s", ip, line);
            ip += 4;
            continue;
        }

        if (info->size == 0) {
            printf("[STRIP] | ------- | %s", line);
            continue;
        }

        printf("[%05d] | %-7d | %s", ip, info->op, line);
        ip += info->size * 4;
    }

    fclose(file);
    return 0;
}
