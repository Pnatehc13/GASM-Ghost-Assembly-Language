#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "gasm.h"

char* trim(char* s) {
    if(!s) return NULL;
    while(*s == ' ' || *s == '\t') s++;
    if(*s == 0) return s;
    char* back = s + strlen(s) - 1;
    while(back > s && (*back == ' ' || *back == '\t' || *back == '\n' || *back == '\r')) back--;
    *(back+1) = '\0';
    return s;
}
int vp = 0;
int dp = 0;
typedef struct 
{
    char name[64];
    int address;
}GlobalVar;
GlobalVar global_table[256];
int gtp = 0;

struct
{
	char name[50];
	int addr;
}symtab[10000];
int tsize = 0;
char libs[255][256];
int pl = 0;

static void strip_comment(char* line)
{
	int in_str = 0;
	int in_chr = 0;
	for (int i = 0; line[i] != '\0'; i++)
	{
		if (line[i] == '\\' && (in_str || in_chr) && line[i + 1] != '\0')
		{
			i++;
			continue;
		}
		if (line[i] == '"' && !in_chr) in_str = !in_str;
		else if (line[i] == '\'' && !in_str) in_chr = !in_chr;
		else if (line[i] == ';' && !in_str && !in_chr)
		{
			line[i] = '\0';
			return;
		}
	}
}

static int is_int_literal(const char* s)
{
	if (!s || *s == '\0') return 0;
	int i = 0;
	if (s[0] == '-' || s[0] == '+') i = 1;
	if (s[i] == '\0') return 0;
	for (; s[i] != '\0'; i++)
	{
		if (s[i] < '0' || s[i] > '9') return 0;
	}
	return 1;
}

void insert(char* s,int a)
{
	if (tsize >= 10000)
	{
		printf("Error: Symbol table full!\n");
		exit(1);
	}
	strncpy(symtab[tsize].name, s, sizeof(symtab[tsize].name) - 1);
	symtab[tsize].name[sizeof(symtab[tsize].name) - 1] = '\0';
	symtab[tsize].addr = a;
	tsize++;
}
int addr(char*s)
{
	for(int i=0;i<tsize;i++)
	{
		if(strcmp(symtab[i].name,s)==0)return symtab[i].addr;
	}
	return -1;
}

int get_global_addr(char* s)
{
	size_t slen = strlen(s);
	if(slen >= 2 && s[0] == '[' && s[slen-1] == ']')
	{
		char varname[64];
		size_t len = slen - 2;
		if (len == 0 || len >= sizeof(varname)) return -1;
		strncpy(varname, s + 1, len);
		varname[len] = '\0';
		for(int i =0;i<gtp;i++)
		{
			if(strcmp(global_table[i].name ,varname) == 0)
			{
				return global_table[i].address;
			}
		}
	}
	return -1;
}


int get_or_add_string(char* s)
{
	char clean[256];
	int j = 0;
	int slen = (int)strlen(s);
	int end = (slen >= 2 && s[slen - 1] == '"') ? slen - 1 : slen;
	for(int i = 1; i < end && j < (int)sizeof(clean) - 1; i++)
	{
		if(s[i] == '\\' && i + 1 < end)
		{
			switch (s[i + 1])
			{
				case 'n': clean[j++] = '\n'; i++; break;
				case 't': clean[j++] = '\t'; i++; break;
				case 'r': clean[j++] = '\r'; i++; break;
				case '\\': clean[j++] = '\\'; i++; break;
				case '"': clean[j++] = '"'; i++; break;
				case '0': clean[j++] = '\0'; i++; break;
				default: clean[j++] = s[i]; break;
			}
		}
		else clean[j++] = s[i];
	}
	clean[j] = '\0';
	
	int offset = 0;
	while(offset < shared_string_ptr) 
	{
		if(strcmp(&shared_string_table[offset], clean) == 0) 
		{
			return DATA_START + offset; 
		}
		offset += (int)strlen(&shared_string_table[offset]) + 1;
	}
	int needed = (int)strlen(clean) + 1;
	if (shared_string_ptr + needed > MAX_STR_TABLE)
	{
		printf("Error: String table overflow!\n");
		exit(1);
	}
	int new_addr = DATA_START + shared_string_ptr;
	memcpy(&shared_string_table[shared_string_ptr], clean, needed);
	shared_string_ptr += needed;
	return new_addr;
}



int csize = 0;
int dsize = 0;
int curr = 0;
int current_global_offset = 0;

void parse1(char* t)
{
	if(strncmp(t,"global_",strlen("global_")) == 0)
	{
		if (gtp >= 256)
		{
			printf("Error: Too many global variables!\n");
			exit(1);
		}
		strncpy(global_table[gtp].name, t, sizeof(global_table[gtp].name) - 1);
		global_table[gtp].name[sizeof(global_table[gtp].name) - 1] = '\0';
		char* size_token = strtok(NULL, " \n\t\r");	
		int element_count = size_token ? atoi(size_token) : 1;
		if (element_count <= 0)
		{
			printf("Error: Invalid size for global '%s'\n", t);
			exit(1);
		}
		if ((long long)current_global_offset + 4LL * element_count > DATA_SIZE)
		{
			printf("Error: Global data overflow at '%s'\n", t);
			exit(1);
		}
		current_global_offset += (4 * element_count);
		global_table[gtp].address = GLOBALS_TOP - current_global_offset;
		gtp++;
		csize+=0;
		return;
	}
	else if(t[0] == '[')
	{
		csize+=4;
		return;
	}
	int i =0;
	while(OCT[i].op !=-1)
	{
		if(strcmp(t,OCT[i].name)==0)
		{
			csize+=(OCT[i].size*4);
			return;
		}
		i++;
	}
	printf("Error: Opcode not Found: '%s'\n", t);
	exit(1);
}

int parse2(char* t,unsigned char* c,int* op)
{
	if(strncmp(t, "global_", 7) == 0) return 0;
	int i=0;
	while(OCT[i].op != -1)
	{
		if(strcmp(t,OCT[i].name)==0)
		{
			if(OCT[i].op == INCLUDE)return 2;
			if(OCT[i].op == FUNC || OCT[i].op == LABEL) return 0;
			*c = OCT[i].op;
			*op = OCT[i].hasarg;
			return 1;
		}
		i++;
	}
	printf("Error: Opcode not Found: '%s'\n", t);
	exit(1);
}



void runPass1(char* path)
{
	
	FILE *source = fopen(path,"r");

	if(!source)
	{
		perror("File Error!");return;
	}

	char line[256];
	while(fgets(line,sizeof(line),source))
	{
		strip_comment(line);
		char* token = strtok(line," \n\t\r");
		if(!token)continue;
		else parse1(token);
		

		char *str = strtok(NULL,"\n\t\r");
        if(str){ str = trim(str);}
		if(strcmp(token,"INCLUDE")==0)
		{
			if (!str || str[0] == '\0')
			{
				printf("Error: INCLUDE missing filename\n");
				exit(1);
			}
			int found = 0;
			for(int i =0;i<pl;i++)
			{
				if(strcmp(libs[i],str)==0) {
					found = 1;
					break;
				}
			}
			if(!found)
			{
				if (pl >= 255)
				{
					printf("Error: Too many INCLUDE files!\n");
					exit(1);
				}
				strncpy(libs[pl], str, sizeof(libs[pl]) - 1);
				libs[pl][sizeof(libs[pl]) - 1] = '\0';
				pl++;
				runPass1(str);//asuming that we are in the same directory...
			}
		}
		if(str && str[0] == '"')
		{
			dsize+=strlen(str);
		}
		else if(str && (strcmp(token,"FUNC")==0 || strcmp(token,"LABEL") == 0))
		{
			insert(str,csize);
		}
				
	}
	fclose(source);
}


void runPass2(char* path,FILE* op)
{
	FILE *source = fopen(path,"r");

	if(!source || !op)
	{
		perror("File Error!");return;
	}
	
	char line[256];
	while(fgets(line,sizeof(line),source))
	{
		strip_comment(line);

		char* token = strtok(line," \n\t\r");
		if(!token)continue;

		unsigned char opcode = 0;
		int arg = 0;
		int has_arg = 0;
		
		int valid = parse2(token,&opcode,&has_arg);
     	if(valid == 1)
     	{
					int op_word = (int)opcode;
					fwrite(&op_word,sizeof(int),1,op);
     	}
     	else if(valid == 2)
     	{
     		char* arg_str = strtok(NULL,"\n\t\r");
            if(arg_str){ arg_str = trim(arg_str);}
			if (!arg_str || arg_str[0] == '\0')
			{
				printf("Error: INCLUDE missing filename\n");
				exit(1);
			}
			int found = 0;
			for(int i =0;i<pl;i++)
			{
				if(strcmp(libs[i],arg_str)==0) {
					found = 1;
					break;
				}
			}
			if(!found)
			{
				if (pl >= 255)
				{
					printf("Error: Too many INCLUDE files!\n");
					exit(1);
				}
				strncpy(libs[pl], arg_str, sizeof(libs[pl]) - 1);
				libs[pl][sizeof(libs[pl]) - 1] = '\0';
				pl++;
				runPass2(arg_str,op);
			}
			continue;
     	}
		else continue;
		
        if(has_arg)
        {
        	char* arg_str = strtok(NULL,"\n\t\r");
            if(arg_str) arg_str = trim(arg_str);

        	if(arg_str)
        	{
						int globaladdr = get_global_addr(arg_str);
						if(globaladdr !=-1)
						{
							arg = globaladdr;
						}
        		else if(opcode == STORE || opcode== LOAD)
        		{
        			if(is_int_literal(arg_str)) arg = atoi(arg_str);
        			else if(arg_str[0] >= 'A' && arg_str[0] <= 'Z' && arg_str[1] == '\0') arg = arg_str[0] - 'A';
        			else
        			{
        				printf("Error: Invalid register '%s'\n", arg_str);
        				exit(1);
        			}
        		}
        		else if(arg_str[0] == '\'')
        		{
        			if (arg_str[1] == '\\' && arg_str[2] != '\0')
        			{
        				switch (arg_str[2])
        				{
        					case 'n': arg = '\n'; break;
        					case 't': arg = '\t'; break;
        					case 'r': arg = '\r'; break;
        					case '\\': arg = '\\'; break;
        					case '\'': arg = '\''; break;
        					case '0': arg = '\0'; break;
        					default: arg = arg_str[2]; break;
        				}
        			}
        			else arg = arg_str[1];
        		}
        		else if(arg_str[0] == '"')
        		{
        			arg = get_or_add_string(arg_str) ;
        		}
        		else if(opcode == CALL || opcode == JMP || opcode == JE|| opcode == JNE || opcode == JL || opcode == JLE || opcode == JG|| opcode == JGE)
        		{
        			arg = addr(arg_str);
        			if(arg == -1)
        			{
        				if (is_int_literal(arg_str)) arg = atoi(arg_str);
        				else
        				{
        					printf("Error: Undefined label '%s'\n", arg_str);
        					exit(1);
        				}
        			}
        		}
        		else arg = atoi(arg_str);
        		
        	}
        	fwrite(&arg,sizeof(int),1,op);    
   	    }
   	    
	}
	fclose(source);
}


int assm_start(char* path)
{
	char bfn[256];
	if (strlen(path) + 5 > sizeof(bfn))
	{
		printf("Error: Input path too long.\n");
		return 1;
	}
	strcpy(bfn,path);
	char* dot = strrchr(bfn,'.');
	char* slash = strrchr(bfn,'/');
	char* bslash = strrchr(bfn,'\\');
	if (bslash && (!slash || bslash > slash)) slash = bslash;
	if(dot && (!slash || dot > slash))strcpy(dot,".bin");
	else strcat(bfn,".bin");

	FILE *op = fopen(bfn,"wb");

	if(!op)
	{
		perror("File Error!");return 1;
	}

	csize = 0;
	dsize = 0;
	curr = 0;
	current_global_offset = 0;
	gtp = 0;
	tsize = 0;
	pl = 0;
	shared_string_ptr = 0;
	memset(libs,0,sizeof(libs));
	
	runPass1(path);

	pl = 0;
	memset(libs,0,sizeof(libs));
	
	printf("Pass 1 Calculated Code Size: %d\n", csize);
	curr = csize;
	printf("Pass 2 Starting String Address at: %d\n",curr);
	runPass2(path,op);
	printf("Final Size: %d\n",csize);
	fclose(op);
	return 0;
}
